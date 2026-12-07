import { expect, test } from "@playwright/test";
import { createDatabase } from "./fixtures";

test("personal edition links to assigned tasks in deadline order and handles an empty agenda", async ({
  page,
}) => {
  const db = createDatabase();
  db.sessionId = "alex";
  await page.route("**/api/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/bootstrap") ? db : { notifications: [] },
    }),
  );
  await page.goto("/my-tasks");
  const lead = page.locator(".edition-lead");
  const today = page.locator(".edition-today a");
  const agenda = page.locator(".edition-agenda a");
  await expect(lead.getByRole("heading")).toHaveText("Описать пользовательские сценарии");
  await expect(today).toHaveAttribute("href", "/projects/sipi/tasks/1");
  await expect(agenda).toHaveCount(3);
  await expect(agenda.first()).toHaveAttribute("href", "/projects/campus/tasks/10");
  await lead.getByRole("link", { name: "Открыть задачу" }).click();
  await expect(page).toHaveURL(/\/projects\/sipi\/tasks\/2$/);

  db.tasks = db.tasks.filter((task) => task.id === "1");
  db.tasks[0].deadlineAt = "";
  await page.goto("/my-tasks");
  await expect(lead.getByRole("heading")).toHaveText(db.tasks[0].title);
  await expect(lead.locator(".edition-flag")).toHaveText("В работе");
  await expect(today).toHaveAttribute("href", "/calendar?day=2026-10-18");
  await expect(agenda).toHaveCount(0);

  db.tasks = [];
  await page.reload();
  await expect(page.getByText("Пока нет назначенных задач", { exact: true })).toBeVisible();
  await expect(lead).toHaveCount(0);
});
