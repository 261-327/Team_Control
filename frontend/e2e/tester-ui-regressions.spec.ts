import { expect, test, type Page } from "@playwright/test";
import { createDatabase, mockEmptyTaskTransfers } from "./fixtures";

const longName = "Абдулла".repeat(14);
const longHandle = "longusername".repeat(10);
const notificationTitle = "Важная задача".repeat(45);

async function mockWorkspace(page: Page) {
  const db = createDatabase();
  db.sessionId = "alex";
  db.users[1].name = longName;
  db.memberships[1].profession = "other";
  db.memberships[1].customRole = "Разработчик".repeat(8);
  db.tasks[0].status = "done";
  db.tasks[0].title = "Реализация проекта и анализ аудитории";
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/colleagues/") && route.request().method() === "POST") {
      return route.fulfill({ status: 400, json: { error: { message: "Коллега не найден." } } });
    }
    return route.fulfill({
      json: path.includes("/bootstrap")
        ? db
        : {
            snapshot: db,
            attachments: [],
            projects: [],
            colleagues: [
              {
                id: 8,
                name: longName,
                username: longHandle,
                bio: "Описание профиля",
                state: "accepted",
                projectIds: [],
              },
            ],
            notifications: [
              {
                id: "8",
                kind: "comment",
                projectId: "sipi",
                taskId: "1",
                title: notificationTitle,
                description: "Новый комментарий",
              },
            ],
          },
    });
  });
  await mockEmptyTaskTransfers(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  return db;
}

for (const width of [320, 720, 1440]) {
  test(`team member details fit at ${width}px`, async ({ page }) => {
    await mockWorkspace(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/projects/sipi/members");
    const rows = page.locator(".member-row");
    await expect(rows).toHaveCount(4);
    for (const row of await rows.all()) {
      const identity = await row.locator(".member-info").boundingBox();
      const profession = await row.locator(".member-profession").boundingBox();
      const access = await row.locator(".member-access").boundingBox();
      expect(profession!.y).toBeGreaterThanOrEqual(identity!.y + identity!.height);
      expect(access!.y).toBeGreaterThanOrEqual(profession!.y + profession!.height);
      expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
        true,
      );
    }
  });
}

test("dark profile and notification states remain readable", async ({ page }) => {
  await mockWorkspace(page);
  await page.addInitScript(() => localStorage.setItem("sipi-theme", "dark"));
  await page.goto("/profile");
  const addColleague = page.getByText("Добавить коллегу", { exact: true });
  await addColleague.hover();
  await expect(addColleague).toHaveCSS("background-color", "rgb(49, 48, 49)");
  await expect(addColleague).toHaveCSS("color", "rgb(245, 242, 232)");
  await addColleague.click();
  await page.getByLabel("Никнейм коллеги").fill("unknown");
  await page.getByRole("button", { name: "Отправить заявку" }).click();
  const error = page.getByRole("alert").filter({ hasText: "Коллега не найден." });
  await expect(error).toBeVisible();
  const icon = await error.locator("svg").boundingBox();
  const text = await error.locator("span").boundingBox();
  expect(Math.abs(icon!.y + icon!.height / 2 - text!.y - text!.height / 2)).toBeLessThan(2);

  await page.getByRole("button", { name: new RegExp(longName) }).click();
  const profile = page.getByRole("dialog");
  await expect(profile.getByRole("heading", { name: longName })).toBeVisible();
  await expect(profile.getByText(`@${longHandle}`)).toBeVisible();
  await page.setViewportSize({ width: 320, height: 760 });
  for (const selector of [".modal-header", ".modal-body"]) {
    expect(
      await profile.locator(selector).evaluate((node) => node.scrollWidth),
    ).toBeLessThanOrEqual((await profile.locator(selector).boundingBox())!.width + 1);
  }
  await profile.getByRole("button", { name: "Закрыть", exact: true }).click();

  await page.getByRole("button", { name: /^Уведомления:/ }).click();
  const notification = page.getByRole("link", { name: /^Важная задача/ });
  await expect(notification).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(notification).toBeFocused();
  await expect(notification).toHaveCSS("background-color", "rgb(49, 48, 49)");
  await notification.hover();
  await expect(notification).toHaveCSS("background-color", "rgb(49, 48, 49)");
  await expect(notification.locator("strong")).toHaveCSS("color", "rgb(245, 242, 232)");
  expect((await notification.boundingBox())!.height).toBeLessThan(160);
});

test("appearance preferences persist and task overlays use them", async ({ page }) => {
  await mockWorkspace(page);
  await page.goto("/profile");
  const theme = page.getByLabel("Тема приложения");
  await theme.selectOption("light");
  const panel = page.locator(".profile-summary");
  await expect(panel).toHaveCSS("background-color", "rgb(20, 20, 20)");
  const backdrop = page.getByLabel("Фон за диалогами");
  const tone = page.getByLabel("Оттенок плашек в светлой теме");
  await backdrop.selectOption("blur");
  await tone.selectOption("warm");
  await page.reload();
  await expect(backdrop).toHaveValue("blur");
  await expect(tone).toHaveValue("warm");
  await expect(panel).toHaveCSS("background-color", "rgb(74, 69, 59)");
  await theme.selectOption("dark");
  await expect(panel).not.toHaveCSS("background-color", "rgb(74, 69, 59)");
  await theme.selectOption("light");
  await page.getByLabel("Навигация на компьютере").selectOption("top");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  const toast = page.locator(".toast");
  await expect(toast).toHaveText("Профиль обновлён");
  const center = await toast.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.left + bounds.width / 2 - innerWidth / 2;
  });
  expect(Math.abs(center)).toBeLessThan(1);

  await page.goto("/projects");
  await expect(page.locator(".project-mini-card").first()).toHaveCSS(
    "background-color",
    "rgb(74, 69, 59)",
  );
  await page.goto("/projects/sipi");
  const newTask = page.getByRole("button", { name: "Новая задача", exact: true });
  await newTask.click();
  const dialog = page.getByRole("dialog", { name: "Новая задача" });
  const backdropStyles = () =>
    dialog.evaluate((node) => {
      const style = getComputedStyle(node, "::backdrop");
      return [style.backgroundColor, style.backdropFilter];
    });
  expect(await backdropStyles()).toEqual(["rgba(0, 0, 0, 0.6)", "blur(5px)"]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
  });
  expect(await backdropStyles()).toEqual(["rgba(0, 0, 0, 0.6)", "none"]);
  await page.keyboard.press("Escape");
  await expect(newTask).toBeFocused();

  await page.goto("/projects/sipi/tasks/1");
  const headings = page.locator(".task-detail-grid h2");
  await expect(headings).toHaveCount(4);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await headings.evaluateAll((items) =>
      items.map((item) => getComputedStyle(item).fontSize),
    );
    expect(new Set(sizes).size).toBe(1);
  }
});

test("search, profile settings and navigation work with the menu hidden", async ({ page }) => {
  const db = await mockWorkspace(page);
  await page.goto("/my-tasks");
  const menu = page.getByRole("button", { name: "Открыть меню" });
  const search = page.getByRole("button", { name: "Поиск по пространству" });
  const notification = page.getByRole("button", { name: /^Уведомления:/ });
  const tasksHeading = page.getByRole("heading", { name: "Мои задачи", exact: true });
  await expect(tasksHeading).toBeVisible();
  const headingSize = await tasksHeading.evaluate((node) => getComputedStyle(node).fontSize);
  await expect(menu).toHaveCount(0);
  for (const width of [1440, 980, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const searchBox = (await search.boundingBox())!;
    const notificationBox = (await notification.boundingBox())!;
    expect([searchBox.width, searchBox.height]).toEqual([
      notificationBox.width,
      notificationBox.height,
    ]);
    await expect(page.getByRole("link", { name: "Календарь", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await search.click();
  const result = page.locator(".search-results a").first();
  await expect(result).toHaveCSS("padding-inline-start", "12px");
  await expect(result).toHaveCSS("padding-inline-end", "12px");
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Открыть профиль" }).click();
  const personal = page.locator(".profile-form");
  await expect(personal.getByLabel("Кнопка меню")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Оформление", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Оформление", exact: true })).toBeVisible();
  const menuSetting = page.getByLabel("Кнопка меню");
  await expect(menuSetting).toHaveValue("hidden");
  await menuSetting.selectOption("shown");
  await page.reload();
  await expect(menu).toBeVisible();
  await menuSetting.selectOption("hidden");
  await expect(menu).toHaveCount(0);
  const email = page.locator(".profile-email");
  await expect(email.getByLabel("Электронная почта")).toHaveValue(db.users[0].email);
  const changeEmail = email.getByRole("button", { name: "Изменить почту" });
  await changeEmail.click();
  await expect(page.getByRole("dialog", { name: "Изменить почту" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(changeEmail).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/projects");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("font-size", headingSize);

  db.sessionId = null;
  await page.goto("/register");
  await expect(page.getByLabel("Электронная почта")).toHaveAccessibleDescription(
    "На неё придёт код подтверждения.",
  );
  await expect(page.getByLabel("Пароль", { exact: true })).toHaveAccessibleDescription(
    "Не меньше 8 символов. Не используй слишком простой пароль.",
  );
});

test("calendar overflow opens the full list even for the already selected day", async ({
  page,
}) => {
  const db = await mockWorkspace(page);
  db.tasks = Array.from({ length: 3 }, (_, i) => ({
    ...db.tasks[0],
    id: String(i + 1),
    title: `Задача на этот день ${i + 1}`,
  }));
  await page.goto("/calendar?day=2026-10-18");
  await page.getByRole("button", { name: "Месяц", exact: true }).click();
  const more = page.getByRole("button", { name: "Ещё 1", exact: true });
  const cell = page.locator(".calendar-cell").filter({ has: more });
  await cell.locator(".calendar-day-button").click();
  await expect(cell.locator(".calendar-day-button")).toHaveAttribute("aria-pressed", "true");
  await more.press("Enter");
  const list = page.locator("#calendar-day-tasks");
  await expect(list.getByRole("heading", { name: /Задачи на 18 окт/ })).toBeFocused();
  await expect(list.getByRole("link", { name: /Задача на этот день 3/ })).toBeVisible();
});

for (const theme of ["light", "dark"]) {
  test(`calendar and profile align adjacent controls in ${theme} theme`, async ({ page }) => {
    await mockWorkspace(page);
    await page.addInitScript((value) => localStorage.setItem("sipi-theme", value), theme);
    await page.goto("/calendar");
    const date = page.getByLabel("Перейти к дате", { exact: true });
    const period = page.getByRole("group", { name: "Вид календаря" });
    const filters = page.getByRole("button", { name: "Фильтры", exact: true });
    const dateBox = (await date.boundingBox())!;
    const periodBox = (await period.boundingBox())!;
    const filtersBox = (await filters.boundingBox())!;
    expect([dateBox.y, dateBox.height]).toEqual([periodBox.y, periodBox.height]);
    expect([dateBox.y, dateBox.height]).toEqual([filtersBox.y, filtersBox.height]);
    await expect(date).toHaveCSS(
      "border-top-color",
      await period.evaluate((node) => getComputedStyle(node).borderTopColor),
    );

    await page.goto("/profile");
    const email = page.locator(".profile-email");
    const address = email.getByLabel("Электронная почта");
    const edit = email.getByRole("button", { name: "Изменить почту" });
    const addressBox = (await address.boundingBox())!;
    const editBox = (await edit.boundingBox())!;
    expect([addressBox.y, addressBox.height]).toEqual([editBox.y, editBox.height]);
    await expect(address).toHaveCSS(
      "border-top-color",
      await edit.evaluate((node) => getComputedStyle(node).borderTopColor),
    );
  });
}
