import { test, expect } from "@playwright/test";
import { createDatabase } from "./fixtures";
import type { TaskTransferRequest } from "../src/types/domain";
test.use({ video: "on" });
test("claim an unassigned task and request one assignee's consent", async ({ page }) => {
  const db = createDatabase();
  db.sessionId = "alex";
  const task = db.tasks.find((t) => t.id === "1")!;
  task.status = "todo";
  task.assigneeId = "";
  task.assigneeIds = [];
  let rows: TaskTransferRequest[] = [];
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/\/$/, "");
    if (path.endsWith("/claim")) {
      task.assigneeId = "alex";
      task.assigneeIds = ["alex"];
      await route.fulfill({ json: { snapshot: db } });
    } else if (path.endsWith("/respond")) {
      expect(route.request().postDataJSON().action).toBe("accept");
      rows[0].status = "accepted";
      task.assigneeIds = ["alex", "danil"];
      task.assigneeId = "alex";
      await route.fulfill({ json: { requests: rows, snapshot: db } });
    } else if (path.includes("/transfer-requests")) {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON().recipientId).toBe("maria");
        rows = [
          {
            id: "1",
            requesterId: "alex",
            requesterName: "Александр",
            recipientId: "maria",
            recipientName: "Мария",
            status: "pending",
            expiresAt: "2030-01-01T12:00:00Z",
          },
        ];
      }
      await route.fulfill({ json: { requests: rows } });
    } else
      await route.fulfill({
        json: path.endsWith("bootstrap") ? db : { notifications: [], colleagues: [], projects: [] },
      });
  });
  await page.goto("/projects/sipi/tasks/1");
  await page.getByRole("button", { name: "Взять на себя", exact: true }).click();
  await expect(
    page.getByText("Задача назначена тебе. Доступные действия со статусом показаны ниже."),
  ).toBeVisible();
  expect(task.status).toBe("todo");
  task.assigneeId = "maria";
  task.assigneeIds = ["maria", "danil"];
  await page.reload();
  await page.getByLabel("У кого запросить задачу").selectOption("maria");
  await page.getByRole("button", { name: "Запросить передачу задачи", exact: true }).click();
  await expect(page.getByText("Запрос отправлен: Мария")).toBeVisible();
  expect(task.assigneeIds).toEqual(["maria", "danil"]);
  db.sessionId = "maria";
  await page.reload();
  await page.getByRole("button", { name: "Принять передачу", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Передать своё назначение?", exact: true });
  await expect(confirm).toBeVisible();
  await page.screenshot({ path: "../docs/evidence/task-transfer-confirm.png", fullPage: true });
  await confirm.getByRole("button", { name: "Передать", exact: true }).click();
  expect(task.assigneeIds).toEqual(["alex", "danil"]);
  expect(task.status).toBe("todo");
  await expect(page.getByRole("button", { name: "Принять передачу", exact: true })).toHaveCount(0);
});
