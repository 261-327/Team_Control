import { expect, test, type Page } from "@playwright/test";
import { createDatabase } from "./fixtures";

async function setup(page: Page, ready = true) {
  const db = createDatabase();
  db.sessionId = "alex";
  const item = {
    id: "recording-1",
    title: "Планирование",
    status: "ready",
    createdAt: db.now,
    error: "",
    canEdit: true,
    revision: 0,
    duration: 10,
    transcript: "Подготовить макет к пятнице.",
    segments: [],
  };
  let uploaded = false;
  let attachment = false;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/\/$/, "");
    if (path.endsWith("/recordings/upload")) {
      expect(request.postDataBuffer()?.toString()).toContain("test.wav");
      uploaded = true;
      await route.fulfill({ json: { recording: item } });
    } else if (path.endsWith("/recordings")) {
      await route.fulfill({
        json: { ready, maxBytes: 3145728, maxSeconds: 600, recordings: uploaded ? [item] : [] },
      });
    } else if (path.endsWith("/recordings/recording-1")) {
      if (request.method() === "PATCH") {
        item.transcript = request.postDataJSON().transcript;
        item.revision++;
      }
      await route.fulfill({ json: { recording: item } });
    } else if (path.endsWith("/assistant/attachments")) {
      attachment = true;
      await route.fulfill({
        json: {
          attachment: {
            id: "file-1",
            fileName: "meeting-transcript.txt",
            fileSize: 64,
            contentType: "text/plain",
            url: "/api/attachment",
          },
        },
      });
    } else if (path.endsWith("/assistant")) {
      await route.fulfill({
        json: {
          turns: [],
          pendingAttachments: attachment
            ? [
                {
                  id: "file-1",
                  fileName: "meeting-transcript.txt",
                  fileSize: 64,
                  contentType: "text/plain",
                  url: "/api/attachment",
                },
              ]
            : [],
          capabilities: {
            chatReady: true,
            imagesReady: false,
            attachmentsReady: true,
            visionReady: false,
            local: true,
            model: "test",
          },
        },
      });
    } else {
      await route.fulfill({
        json: path.endsWith("bootstrap") ? db : { snapshot: db, notifications: [] },
      });
    }
  });
  await page.goto("/projects/sipi/meetings");
}

async function upload(page: Page) {
  await page.getByLabel("Название встречи").fill("Планирование");
  await page.getByLabel("Или загрузите аудио").setInputFiles({
    name: "test.wav",
    mimeType: "audio/wav",
    buffer: Buffer.from("RIFFtestWAVEdata"),
  });
  await page.getByRole("button", { name: "Расшифровать запись", exact: true }).click();
  await expect(page.getByRole("button", { name: "Открыть текст" })).toBeVisible();
}

test("worker offline: explicit status, no false working upload", async ({ page }) => {
  await setup(page, false);
  await expect(
    page.getByText("Обработчик «Связи» пока не подключён.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Расшифровать запись", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Записать с микрофона" })).toBeDisabled();
});

test("upload, edit transcript, forward to task draft without creating tasks", async ({
  page,
}, testInfo) => {
  let unexpected = false;
  page.on("request", (request) => {
    if (/\/api\/tasks\/?$/.test(request.url()) && request.method() === "POST") unexpected = true;
  });
  await setup(page);
  await upload(page);
  await page.screenshot({ path: testInfo.outputPath("meetings-desktop.png"), fullPage: true });
  await page.getByRole("button", { name: "Открыть текст" }).click();
  await page.getByLabel("Расшифровка", { exact: true }).fill("Подготовить прототип в четверг.");
  await expect(page.getByRole("button", { name: "Черновик задач", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Сохранить текст" }).click();
  await expect(page.getByRole("button", { name: "Черновик задач", exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("meeting-transcript.png"), fullPage: true });
  await page.getByRole("button", { name: "Черновик задач", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Сипи AI" })).toBeVisible();
  await expect(page.getByText("meeting-transcript.txt", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Черновик задач", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(unexpected).toBe(false);
});

test("mobile layout and oversize recording", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await page
    .getByLabel("Или загрузите аудио")
    .setInputFiles({ name: "large.wav", mimeType: "audio/wav", buffer: Buffer.alloc(3145729) });
  await expect(page.getByText("Выберите непустую запись до 3 МБ.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Расшифровать запись", exact: true }),
  ).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("microphone denial falls back to upload", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => Promise.reject(new DOMException("denied", "NotAllowedError")) },
    });
  });
  await setup(page);
  await page.getByRole("button", { name: "Записать с микрофона" }).click();
  await expect(page.getByText("Доступ к микрофону не разрешён.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Или загрузите аудио")).toBeEnabled();
});

test("microphone stops when navigating away", async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as { speechStopped: number };
    state.speechStopped = 0;
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => ({
          getTracks: () => [
            {
              stop: () => {
                state.speechStopped++;
              },
            },
          ],
        }),
      },
    });
    class Recorder {
      static isTypeSupported() {
        return true;
      }
      state = "inactive";
      mimeType = "audio/webm";
      onstop?: () => void;
      ondataavailable?: (event: { data: Blob }) => void;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["recorded"]) });
        this.onstop?.();
      }
    }
    Object.defineProperty(window, "MediaRecorder", { value: Recorder });
  });
  await setup(page);
  await page.getByRole("button", { name: "Записать с микрофона" }).click();
  await expect(page.getByRole("button", { name: /Остановить ·/ })).toBeVisible();
  await page.getByRole("link", { name: /Материалы/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { speechStopped: number }).speechStopped))
    .toBeGreaterThan(0);
});
