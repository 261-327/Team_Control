import { expect, test } from "@playwright/test";
import { createDatabase } from "./fixtures";

for (const width of [320, 375, 768, 1440]) {
  test(`dashboard shares a leading edge and aligned metric rows at ${width}px`, async ({
    page,
  }) => {
    const db = createDatabase();
    db.sessionId = "alex";
    await page.route("**/api/**", (route) =>
      route.fulfill({
        json: route.request().url().includes("bootstrap") ? db : { notifications: [] },
      }),
    );
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/my-tasks");
    for (const compact of [false, true]) {
      await page.evaluate(
        (value) => localStorage.setItem("sipi-interface-compact", String(value)),
        compact,
      );
      await page.reload();
      await expect(page.locator(".app-shell")).toHaveAttribute("data-compact", String(compact));
      await page.locator(".stat-card strong").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      const bounds = await page.evaluate(() => {
        const edge = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect().left;
        const leadingEdges = [
          ".edition-overdue span",
          ".stat-card strong",
          ".tasks-panel h2",
          ".task-tabs button",
          ".tasks-panel .search-field",
          ".task-group-label strong",
        ].map(edge);
        const offsets = Array.from(document.querySelectorAll(".stat-card")).map(
          (card) =>
            card.querySelector("strong")!.getBoundingClientRect().top -
            card.getBoundingClientRect().top,
        );
        return { leadingEdges, offsets };
      });
      for (const values of Object.values(bounds)) {
        expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
      }
    }
  });
}
