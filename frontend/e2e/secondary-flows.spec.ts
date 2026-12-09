import { expect, test } from "@playwright/test";
import { register, createProject } from "./helpers";

test("project creation, column settings, materials and safe cancellation persist together", async ({
  page,
}) => {
  await register(page);
  await createProject(page);
  await page.getByRole("button", { name: "Новая задача", exact: true }).click();
  await page.getByLabel("Название задачи").fill("Черновик, который не должен сохраниться");
  await page.keyboard.press("Escape");
  const discard = page.getByRole("dialog", { name: "Закрыть без сохранения?" });
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Продолжить редактирование", exact: true }).click();
  await expect(page.getByLabel("Название задачи")).toHaveValue(
    "Черновик, который не должен сохраниться",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Не сохранять", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  await expect(
    page.getByRole("link", { name: /Черновик, который не должен сохраниться/ }),
  ).toHaveCount(0);

  await page.goto("/projects/new");
  await page.getByLabel("Название проекта").fill("Учебный проект для проверки интерфейса");
  await page.getByLabel("Описание").fill("Проверяем работу связанного пространства.");
  await page.getByRole("button", { name: "Создать проект", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Учебный проект для проверки интерфейса" }),
  ).toBeVisible();
  const projectUrl = page.url();
  await page.getByRole("link", { name: "Настройки", exact: true }).click();
  await page.getByRole("button", { name: "Изменить колонку «К выполнению»", exact: true }).click();
  const column = page.getByRole("dialog", { name: "Настройки этапа" });
  await column.getByLabel("Название", { exact: false }).fill("Запланировано");
  await column.getByLabel("Лимит задач").fill("7");
  await column.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: /Материалы/ }).click();
  await page.getByRole("button", { name: "Добавить ссылку", exact: true }).click();
  const material = page.getByRole("dialog", { name: "Новый материал" });
  await material.getByLabel("Название", { exact: false }).fill("Требования к защите");
  await material.getByLabel("Ссылка", { exact: false }).fill("https://example.com/requirements");
  await material.getByRole("button", { name: "Добавить материал", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Требования к защите", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: /example.com/ })).toHaveAttribute(
    "href",
    "https://example.com/requirements",
  );
  await page.goto(projectUrl);
  await page.getByRole("button", { name: "Доска", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Запланировано", exact: true })).toBeVisible();
  await expect(page.getByText("0 / 7", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Черновик, который не должен сохраниться/ }),
  ).toHaveCount(0);
});

test("profile separates personal and account details and saves the names independently", async ({
  page,
}) => {
  await register(page);
  await page.goto("/profile");
  const personal = page.getByRole("region", { name: "Личная информация" });
  const account = page.getByRole("region", { name: "Данные аккаунта" });
  await expect(account.getByLabel("Никнейм")).toBeVisible();
  await expect(account.getByLabel("Электронная почта")).toBeVisible();
  await expect(account.getByRole("button", { name: "Изменить аватар" })).toBeVisible();
  const summary = page.locator(".profile-summary");
  const appearance = page.getByRole("region", { name: "Оформление", exact: true });
  const colleagues = page.getByRole("region", { name: "Коллеги", exact: true });
  const roles = page.getByRole("region", { name: "Роли в проектах", exact: true });
  const summaryDesktop = (await summary.boundingBox())!;
  const personalDesktop = (await personal.boundingBox())!;
  const accountDesktop = (await account.boundingBox())!;
  const appearanceDesktop = (await appearance.boundingBox())!;
  const colleaguesDesktop = (await colleagues.boundingBox())!;
  const rolesDesktop = (await roles.boundingBox())!;
  expect(personalDesktop.x).toBeGreaterThanOrEqual(summaryDesktop.x + summaryDesktop.width);
  expect(summaryDesktop.y).toBeCloseTo(personalDesktop.y, 0);
  expect(accountDesktop.x).toBeGreaterThanOrEqual(personalDesktop.x + personalDesktop.width);
  expect(accountDesktop.y).toBeCloseTo(personalDesktop.y, 0);
  expect(accountDesktop.height).toBeCloseTo(personalDesktop.height, 0);
  expect(summaryDesktop.height).toBeCloseTo(personalDesktop.height, 0);
  expect(colleaguesDesktop.x).toBeCloseTo(summaryDesktop.x, 0);
  expect(colleaguesDesktop.width).toBeCloseTo(summaryDesktop.width, 0);
  expect(colleaguesDesktop.y).toBeGreaterThanOrEqual(summaryDesktop.y + summaryDesktop.height);
  expect(rolesDesktop.x).toBeCloseTo(personalDesktop.x, 0);
  expect(rolesDesktop.y).toBeGreaterThan(accountDesktop.y + accountDesktop.height);
  expect(colleaguesDesktop.y).toBeCloseTo(rolesDesktop.y, 0);
  expect(colleaguesDesktop.height).toBeCloseTo(rolesDesktop.height, 0);
  expect(appearanceDesktop.x).toBeCloseTo(rolesDesktop.x, 0);
  expect(appearanceDesktop.y).toBeGreaterThanOrEqual(rolesDesktop.y + rolesDesktop.height);
  expect(appearanceDesktop.x + appearanceDesktop.width).toBeCloseTo(
    accountDesktop.x + accountDesktop.width,
    0,
  );
  await personal.getByLabel("Имя", { exact: true }).fill("Александр Павел");
  await personal.getByLabel("Фамилия", { exact: true }).fill("Проверкин");
  await personal.getByLabel("О себе").fill("Работаю над проектом.");
  await page.getByRole("button", { name: "Сохранить изменения", exact: true }).click();
  await expect(page.locator(".profile-summary h2")).toHaveText("Александр Павел Проверкин");
  await page.reload();
  await expect(personal.getByLabel("Имя", { exact: true })).toHaveValue("Александр Павел");
  await expect(personal.getByLabel("Фамилия", { exact: true })).toHaveValue("Проверкин");
  await expect(personal.getByLabel("О себе")).toHaveValue("Работаю над проектом.");
  await page.setViewportSize({ width: 375, height: 812 });
  const personalMobile = (await personal.boundingBox())!;
  const accountMobile = (await account.boundingBox())!;
  expect(accountMobile.x).toBeCloseTo(personalMobile.x, 0);
  expect(accountMobile.y).toBeGreaterThanOrEqual(personalMobile.y + personalMobile.height);
  const summaryMobile = (await summary.boundingBox())!;
  const appearanceMobile = (await appearance.boundingBox())!;
  const colleaguesMobile = (await colleagues.boundingBox())!;
  const rolesMobile = (await roles.boundingBox())!;
  expect(colleaguesMobile.y).toBeGreaterThanOrEqual(summaryMobile.y + summaryMobile.height);
  expect(personalMobile.y).toBeGreaterThanOrEqual(colleaguesMobile.y + colleaguesMobile.height);
  expect(rolesMobile.y).toBeGreaterThanOrEqual(accountMobile.y + accountMobile.height);
  expect(appearanceMobile.y).toBeGreaterThanOrEqual(rolesMobile.y + rolesMobile.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
