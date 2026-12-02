import { expect, test } from "@playwright/test";
import { createDatabase } from "./fixtures";

for (const width of [375, 1280]) {
  test(`project sections and first board cards at ${width}px`, async ({ page }) => {
    const db = createDatabase();
    db.sessionId = "alex";
    await page.route("**/api/**", (route) =>
      route.fulfill({
        json: route.request().url().includes("bootstrap") ? db : { notifications: [] },
      }),
    );
    await page.setViewportSize({ width, height: 720 });
    await page.goto("/projects/sipi");
    const nav = page.getByRole("navigation", { name: "Разделы проекта" });
    for (const [label, suffix, content] of [
      ["Команда", "/members", ".members-panel"],
      ["Материалы", "/materials", ".materials-grid"],
      ["Статистика", "/statistics", ".statistics-panel"],
      ["Настройки", "/settings", ".settings-page"],
      ["Задачи", "", ".board-toolbar"],
    ]) {
      const link = nav.getByRole("link", { name: new RegExp(label) });
      await link.click();
      await expect(page).toHaveURL(new RegExp("/projects/sipi" + suffix + "$"));
      await expect(link).toHaveAttribute("aria-current", "page");
      await expect(page.locator(content).first()).toBeVisible();
    }
    await page.goBack();
    await expect(nav.getByRole("link", { name: "Настройки" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.goForward();
    await page.getByRole("button", { name: "Доска", exact: true }).click();
    await expect(page.locator(".task-card").first()).toBeInViewport();
    const strip = await page.locator(".project-strip").boundingBox();
    const card = await page.locator(".task-card").first().boundingBox();
    console.log({ width, headerHeight: strip?.height, firstCardTop: card?.y });
    if (width >= 1000) {
      expect(strip!.height).toBeLessThan(120);
      await expect(page.locator(".task-column").last()).toBeInViewport();
    }
  });
}
