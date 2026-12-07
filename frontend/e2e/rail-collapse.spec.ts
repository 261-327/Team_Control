import { test, expect } from "@playwright/test";
import { createDatabase } from "./fixtures";
test("rail controls, collapse, logo focus and mobile fallback", async ({ page }) => {
  const db = createDatabase();
  db.sessionId = "alex";
  await page.addInitScript(() => {
    localStorage.setItem("sipi-interface-sidebar", "true");
    localStorage.setItem("sipi-interface-show-menu", "true");
  });
  await page.route("**/api/**", (r) =>
    r.fulfill({
      json: r.request().url().includes("bootstrap")
        ? db
        : {
            notifications: [],
            projects: [],
            colleagues: [],
            incoming: [],
            outgoing: [],
            turns: [],
          },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/calendar");
  const rail = page.locator(".workspace-rail"),
    main = page.locator("main");
  const logo = rail.locator(".rail-brand");
  await logo.click();
  await expect(page).toHaveURL(/my-tasks$/);
  expect(await logo.evaluate((e) => e.matches(":focus-visible"))).toBe(false);
  const widths = await rail
    .locator(".rail-sections a")
    .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().width));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
  await rail.getByRole("button", { name: "Помощь и о проекте" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  for (const name of [
    /^Поиск по пространству$/,
    /^Уведомления/,
    /^Открыть ИИ-помощника$/,
    /^Открыть меню$/,
  ]) {
    await rail.getByRole("button", { name }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
  }
  const area = await main.boundingBox();
  await rail.getByRole("button", { name: "Скрыть боковую панель" }).click();
  await expect
    .poll(async () => (await main.boundingBox())!.width)
    .toBeGreaterThan(area!.width + 150);
  await page.reload();
  await expect(rail.getByRole("button", { name: "Показать боковую панель" })).toBeVisible();
  await rail.getByRole("button", { name: "Показать боковую панель" }).click();
  await expect(logo).toBeVisible();
  await page.getByRole("link", { name: "Перейти к содержимому" }).focus();
  await page.keyboard.press("Tab");
  await expect(logo).toBeFocused();
  expect(await logo.evaluate((e) => e.matches(":focus-visible"))).toBe(true);
  await page.setViewportSize({ width: 375, height: 820 });
  await expect(rail.locator(".rail-toggle")).toBeHidden();
  await expect(rail.getByRole("link", { name: "Открыть профиль" })).toBeVisible();
  await expect(rail.locator(".rail-help")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
