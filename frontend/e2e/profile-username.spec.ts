import { expect, test } from "@playwright/test";
import { register } from "./helpers";

test("смена никнейма показывает конфликт и сохраняет свободный ник после перезагрузки", async ({
  browser,
  page,
}) => {
  const peerContext = await browser.newContext();
  const peer = await register(await peerContext.newPage());
  await peerContext.close();
  const owner = await register(page);
  await page.goto("/profile");
  const account = page.getByRole("region", { name: "Данные аккаунта" });
  const current = account.getByLabel("Никнейм", { exact: true });
  await expect(current).toHaveValue(owner.username);
  await account.getByRole("button", { name: "Изменить ник", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Изменить никнейм", exact: true });
  const input = dialog.getByRole("textbox", { name: "Новый никнейм", exact: true });
  const save = dialog.getByRole("button", { name: "Сохранить никнейм", exact: true });
  await input.fill("@" + peer.username.toUpperCase());
  await save.click();
  await expect(dialog.getByText("Этот никнейм уже занят.")).toBeVisible();

  const newName = "new_" + owner.username;
  await input.fill("@" + newName.toUpperCase());
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(current).toHaveValue(newName);
  await expect(page.locator(".profile-summary .profile-username")).toHaveText("@" + newName);
  await page.reload();
  await expect(current).toHaveValue(newName);
});
