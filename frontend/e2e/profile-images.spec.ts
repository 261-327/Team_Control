import { expect, test } from "@playwright/test";
import { createProject, register } from "./helpers";

test("Аватар и значок проекта сохраняются после перезагрузки", async ({ page }) => {
  await register(page);
  await page.goto("/profile");
  await page.getByLabel("Загрузить аватар").setInputFiles("public/icons/sipi-192.png");
  const avatar = page.locator(".profile-summary .avatar img");
  await expect(avatar).toBeVisible();
  await page.reload();
  await expect(avatar).toBeVisible();

  const projectId = await createProject(page);
  await page.goto(`/projects/${projectId}/settings`);
  await page.getByLabel("Загрузить изображение").setInputFiles("public/icons/sipi-192.png");
  const projectImage = page.locator(".settings-page .project-icon img");
  await expect(projectImage).toBeVisible();
  await page.reload();
  await expect(projectImage).toBeVisible();
  await page.getByLabel("Готовый значок").selectOption("chart");
  await expect(projectImage).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Готовый значок")).toHaveValue("chart");
});
