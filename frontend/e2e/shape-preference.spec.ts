import { expect, test } from "@playwright/test";
import { createDatabase, mockEmptyTaskTransfers } from "./fixtures";

test("shape preference applies to task details, controls and dialogs after navigation and reload", async ({
  page,
}) => {
  const db = createDatabase();
  db.sessionId = "alex";
  db.tasks[0].tag = "";
  await page.route("**/api/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("bootstrap")
        ? db
        : {
            notifications: [],
            colleagues: [],
            incoming: [],
            outgoing: [],
            projects: [],
            turns: [],
          },
    }),
  );
  await mockEmptyTaskTransfers(page);
  for (const [shape, panel, control] of [
    ["rounded", "16px", "8px"],
    ["pill", "24px", "999px"],
    ["sharp", "0px", "0px"],
  ]) {
    await page.goto("/profile");
    await page.getByText("Дополнительно", { exact: true }).click();
    const preference = page.getByLabel("Форма элементов");
    await preference.selectOption(shape);
    await page.reload();
    await expect(preference).toHaveValue(shape);
    await page.goto("/projects/sipi/tasks/1");
    for (const selector of [".task-properties", ".task-ai-hint", ".task-detail-heading"]) {
      await expect(page.locator(selector)).toHaveCSS("border-top-left-radius", panel);
    }
    await expect(
      page.locator(".task-properties dt").filter({ hasText: "Направление" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Редактировать", exact: true }).first(),
    ).toHaveCSS("border-radius", control);
    const search = page.getByRole("button", { name: "Поиск по пространству", exact: true });
    if (shape === "pill") await expect(search).toHaveCSS("border-radius", control);
    await search.click();
    await expect(page.getByRole("dialog")).toHaveCSS("border-top-left-radius", panel);
    await page.keyboard.press("Escape");
  }
});
