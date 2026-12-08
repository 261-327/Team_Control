import { expect, test, type Page } from "@playwright/test";
import { createDatabase } from "./fixtures";
import { isAssigned, allowedTransitions } from "../src/lib/permissions";
import { filterTasks, defaultFilters } from "../src/features/tasks/TaskViews";

async function mockWorkspace(page: Page, many = false) {
  const db = createDatabase();
  db.sessionId = "alex";
  db.projects = db.projects.filter((p) => p.id === "sipi" || p.id === "campus");
  if (many)
    db.tasks = Array.from({ length: 51 }, (_, i) => ({
      ...db.tasks[0],
      id: `test-${i}`,
      title: `Задача ${i}`,
      assigneeId: "maria",
      assigneeIds: ["maria", "alex"],
      status: i === 50 ? "done" : "todo",
    }));
  await page.route("**/api/**", (route) =>
    route.fulfill({
      json: new URL(route.request().url()).pathname.includes("bootstrap")
        ? db
        : {
            notifications: [],
            colleagues: [],
            projects: [],
            turns: [],
            capabilities: { chatReady: true, local: false },
          },
    }),
  );
  return db;
}

test("every assignee is included, filters intersect and foreign tasks stay inaccessible", () => {
  const db = createDatabase();
  db.sessionId = "alex";
  const task = {
    ...db.tasks[0],
    assigneeId: "maria",
    assigneeIds: ["maria", "alex"],
    status: "todo" as const,
  };
  expect(isAssigned(task, "alex")).toBe(true);
  expect(isAssigned(task, null)).toBe(false);
  expect(allowedTransitions(db, task)).toEqual(["in_progress"]);
  expect(allowedTransitions(db, { ...task, projectId: "robotics" })).toEqual([]);
  const snapshot = { ...db, connectionError: "" };
  expect(
    filterTasks([task], { ...defaultFilters, mine: true, status: "todo" }, snapshot),
  ).toHaveLength(1);
  expect(
    filterTasks([task], { ...defaultFilters, mine: true, status: "done" }, snapshot),
  ).toHaveLength(0);
  expect(
    filterTasks([task], { ...defaultFilters, assignee: "alex", query: "no match" }, snapshot),
  ).toHaveLength(0);
});

for (const width of [375, 1440]) {
  test(`active tasks, pagination, calendar date and headers at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockWorkspace(page, true);
    const response = await page.goto("/my-tasks");
    expect(response?.headers()["x-content-type-options"]).toBe("nosniff");
    expect(response?.headers()["x-frame-options"]).toBe("DENY");
    await page.getByRole("button", { name: /^Открытые 50$/ }).click();
    const list = page.getByRole("region", { name: "Список задач" });
    await expect(list.locator(".desk-row")).toHaveCount(30);
    await list.getByRole("button", { name: "Показать ещё" }).click();
    await expect(list.locator(".desk-row")).toHaveCount(50);
    await page.getByLabel("Найти задачу", { exact: true }).fill("Задача 49");
    await expect(list.locator(".desk-row")).toHaveCount(1);
    await expect(list.locator(".desk-row").getByText("Задача 49", { exact: true })).toBeVisible();
    await page.getByLabel("Найти задачу", { exact: true }).fill("");
    await page.getByRole("button", { name: /^Завершённые 1$/ }).click();
    await expect(list.locator(".desk-row")).toHaveCount(1);
    await page.goto("/calendar");
    await page.getByLabel("Перейти к дате", { exact: true }).fill("2028-02-29");
    await expect(page.getByRole("heading", { name: /Задачи на 29 фев/ })).toBeVisible();
    await expect(page.getByLabel("Перейти к дате", { exact: true })).toHaveValue("2028-02-29");
    await page.screenshot({
      animations: "disabled",
      path: `../docs/evidence/backlog-calendar-${width}.png`,
      fullPage: true,
    });
  });
}

test("search suggests only accessible projects and help close button stays visible", async ({
  page,
}) => {
  await mockWorkspace(page);
  await page.addInitScript(() => localStorage.setItem("sipi-interface-show-menu", "true"));
  await page.goto("/my-tasks");
  await page.getByRole("button", { name: "Поиск по пространству", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Найти в пространстве" });
  await expect(dialog.locator(".search-results a")).toHaveCount(2);
  await expect(dialog.getByText("Робототехника", { exact: true })).toHaveCount(0);
  await dialog.getByLabel("Поиск проектов и задач").fill("ничегонет");
  await expect(dialog.getByText("Ничего не нашлось")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Открыть меню" }).click();
  await page.locator(".project-nav-toggle").click();
  await expect(page.locator("#sidebar-projects")).toBeHidden();
  await page.locator(".project-nav-toggle").click();
  await expect(page.locator("#sidebar-projects")).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 500 });
  await page
    .getByRole("dialog", { name: "Меню пространства" })
    .getByRole("button", { name: /Помощь и о проекте/ })
    .click();
  const help = page.getByRole("dialog", { name: "О Сипи" });
  await help.locator(".modal-body").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(help.getByRole("button", { name: "Закрыть", exact: true })).toBeInViewport();
  await page.screenshot({ animations: "disabled", path: "../docs/evidence/backlog-help.png" });
});

test("password visibility preserves value and does not submit the form", async ({ page }) => {
  await page.route("**/api/bootstrap", (route) => route.fulfill({ json: createDatabase() }));
  await page.goto("/login");
  const input = page.getByLabel("Пароль", { exact: true });
  await input.fill("Example-not-a-real-password!");
  await page.getByRole("button", { name: "Показать пароль", exact: true }).click();
  await expect(input).toHaveAttribute("type", "text");
  await expect(input).toHaveValue("Example-not-a-real-password!");
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("button", { name: "Скрыть пароль", exact: true }).click();
  await expect(input).toHaveAttribute("type", "password");
});

for (const width of [320, 375, 768, 1440]) {
  test(`long projects and assistant stay usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const db = await mockWorkspace(page);
    db.projects[0].name = "Длинноеназваниебезпробелов".repeat(12);
    db.projects[0].description = "Описание проекта ".repeat(80);
    await page.goto("/projects");
    await expect(page.locator(".project-mini-card").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
    const title = page.locator(".project-mini-card h3").first();
    expect(await title.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(70);
    await page.screenshot({
      animations: "disabled",
      path: `../docs/evidence/backlog-projects-${width}.png`,
      fullPage: true,
    });
    await page.locator(".assistant-launcher").click();
    const chat = page.getByRole("dialog");
    const input = chat.getByLabel("Сообщение помощнику", { exact: true });
    await expect(input).toBeVisible();
    await input.fill("Помоги разобраться с проектом");
    await expect(
      chat.getByRole("button", { name: "Отправить сообщение", exact: true }),
    ).toBeEnabled();
    if (width <= 375) {
      await page.setViewportSize({ width, height: 500 });
      await expect(input).toBeInViewport();
      await expect(
        chat.getByRole("button", { name: "Отправить сообщение", exact: true }),
      ).toBeInViewport();
    }
    await chat.getByRole("button", { name: "Как работает помощник" }).click();
    await expect(page.getByRole("dialog", { name: "Как работает помощник" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.screenshot({
      animations: "disabled",
      path: `../docs/evidence/backlog-assistant-${width}.png`,
    });
  });
}

test("required-field messages are Russian and clear after editing", async ({ page }) => {
  await page.route("**/api/bootstrap", (route) => route.fulfill({ json: createDatabase() }));
  await page.goto("/login");
  const password = page.getByLabel("Пароль", { exact: true });
  await page.getByRole("button", { name: "Продолжить", exact: true }).click();
  expect(await password.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe(
    "Заполни это поле.",
  );
  await password.fill("Example-password-42!");
  expect(await password.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe("");
});

test("calendar and list share status colors and completed tasks are never overdue", async ({
  page,
}) => {
  const db = await mockWorkspace(page);
  db.tasks = (["todo", "in_progress", "in_review", "done"] as const).map((status, i) => ({
    ...db.tasks[0],
    id: `status-${i}`,
    status,
    assigneeId: "alex",
    assigneeIds: ["alex"],
    deadlineAt: `2026-10-${12 + i}T18:00:00+03:00`,
  }));
  await page.goto("/calendar");
  for (const status of ["todo", "in_progress", "in_review", "done"]) {
    const card = page.locator(`.calendar-task.status-${status}`);
    const badge = page.locator(`.status-badge.status-${status}`);
    await expect(card).toBeVisible();
    await expect(badge).toBeVisible();
    expect(await card.evaluate((el) => getComputedStyle(el).color)).toBe(
      await badge.evaluate((el) => getComputedStyle(el).color),
    );
  }
  await expect(page.locator(".calendar-task.status-done")).not.toHaveClass(/deadline-overdue/);
  await expect(page.locator(".calendar-task.status-todo")).toContainText("Просрочено");
  await page.getByRole("button", { name: "Фильтры" }).click();
  await page.getByLabel("Срок", { exact: true }).selectOption("overdue");
  await expect(page.locator(".calendar-task.status-done")).toHaveCount(0);
  await expect(page.locator(".calendar-task")).toHaveCount(3);
});

for (const width of [375, 1440]) {
  test(`home navigation and project creation have working unambiguous entry points at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const db = await mockWorkspace(page);
    await page.goto("/projects");
    const home = page.getByRole("link", { name: "На главную: мои задачи" });
    await expect(home).toBeVisible();
    await home.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/my-tasks$/);
    db.projects = [];
    db.memberships = [];
    db.tasks = [];
    await page.goto("/projects");
    const create = page
      .getByRole("main")
      .getByRole("link", { name: "Создать проект", exact: true });
    await expect(create).toHaveCount(1);
    await expect(create).toBeVisible();
    await create.click();
    await expect(page).toHaveURL(/projects\/new$/);
  });
}

for (const width of [320, 390, 1440]) {
  test(`assistant onboarding and single scroll area at ${width}px`, async ({ page }) => {
    await mockWorkspace(page);
    await page.setViewportSize({ width, height: width === 320 ? 500 : 850 });
    await page.goto("/my-tasks");
    const launch = page.locator(".assistant-launcher");
    await launch.click();
    const panel = page.getByRole("dialog", { name: "Сипи AI" });
    await expect(panel.getByText("Как начать работу")).toBeVisible();
    const header = (await panel.locator(".modal-header").boundingBox())!;
    const context = (await panel.locator("#assistant-project").boundingBox())!;
    expect(context.y - header.y - header.height).toBeGreaterThanOrEqual(6);
    await expect(
      panel.getByRole("group", { name: "Режим помощника" }).getByRole("button"),
    ).toHaveCount(3);
    await expect(panel.locator(".assistant-messages")).toHaveCSS("overflow-y", "auto");
    await expect(panel.locator(".assistant-composer")).toHaveCSS("overflow-y", "visible");
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const input = panel.getByLabel("Сообщение помощнику");
    const send = panel.getByRole("button", { name: "Отправить сообщение" });
    await expect(send).toBeInViewport();
    const box = (await input.boundingBox())!;
    expect((await send.boundingBox())!.x).toBeGreaterThan(box.x + box.width / 2);
    await panel.getByText("Понятно").click();
    await input.fill("Составь план");
    await panel.getByRole("button", { name: "Черновик задач" }).click();
    await expect(send).toBeDisabled();
    await input.press("Enter");
    if (width < 400) {
      await page.setViewportSize({ width, height: 320 });
      await expect(send).toBeInViewport({ ratio: 1 });
      await expect(input).toBeInViewport({ ratio: 1 });
      expect((await panel.locator(".assistant-messages").boundingBox())!.height).toBeGreaterThan(
        48,
      );
      await page.setViewportSize({ width, height: 700 });
    }
    await panel.locator("#assistant-project").selectOption("sipi");
    await expect(input).toHaveValue("Составь план");
    await expect(send).toBeEnabled();
    await expect(panel.getByRole("button", { name: "Черновик задач" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.keyboard.press("Escape");
    await launch.click();
    await expect(panel.getByText("С чего начнём?")).toBeVisible();
    await expect(panel.getByText("Как начать работу")).toHaveCount(0);
    await panel.getByRole("button", { name: "Как работает помощник" }).click();
    const guide = page.getByRole("dialog", { name: "Как работает помощник" });
    await expect(guide).toBeVisible();
    await guide.getByText("Понятно").click();
    await expect(guide).toHaveCount(0);
  });
}

test("workspace loading screen remains visible until bootstrap completes", async ({ page }) => {
  await mockWorkspace(page);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/bootstrap**", async (route) => {
    await wait;
    await route.fallback();
  });
  try {
    await page.goto("/my-tasks", { waitUntil: "domcontentloaded" });
    const loader = page.locator(".edition-loading");
    await expect(loader).toContainText("Загрузка страницы");
    await expect(loader.locator(".loading-track i")).toBeVisible();
  } finally {
    release();
  }
  await expect(page.locator(".desk-heading")).toBeVisible();
  await expect(page.locator(".edition-loading")).toHaveCount(0);
});

test("deadline chart uses Moscow dates and follows task filters", async ({ page }) => {
  const db = await mockWorkspace(page, true);
  db.now = "2026-12-07T22:00:00Z";
  db.tasks = db.tasks.slice(0, 2);
  db.tasks[0].createdAt = db.now;
  db.tasks[0].deadlineAt = "2026-12-09T22:00:00Z";
  db.tasks[1].deadlineAt = "2026-12-15T12:00:00Z";
  await page.goto("/my-tasks");
  const chart = page.getByRole("region", { name: "Сроки задач" });
  await expect(chart.locator("i")).toHaveCSS("grid-column-end", "4");
  await chart.getByRole("button", { name: "На неделю вперёд" }).click();
  await expect(chart.getByRole("link")).toContainText("Задача 1");
  await page.getByLabel("Найти задачу", { exact: true }).fill("Задача 0");
  await expect(chart.getByRole("link")).toHaveCount(0);
});
