import { expect, test } from "@playwright/test";

test("Код можно вставить и исправить по цифре на телефоне в обеих темах", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.route("**/api/bootstrap", (route) =>
    route.fulfill({
      json: {
        sessionId: null,
        authChallenge: {
          email: "student@example.com",
          mode: "login",
          delivery: "email",
          expiresAt: Date.now() + 300000,
          resendAt: Date.now() + 60000,
        },
      },
    }),
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/login");
  const field = page.getByLabel("Шестизначный код");
  await field.fill("012345");
  await expect(page.locator(".code-cells > span")).toHaveText(["0", "1", "2", "3", "4", "5"]);
  const third = await page.locator(".code-cells > span").nth(2).boundingBox();
  await page.mouse.click(third!.x + third!.width / 2, third!.y + third!.height / 2);
  await page.keyboard.type("9");
  await expect(field).toHaveValue("019345");
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
      "href",
      scheme === "dark" ? /sipi-dark-192/ : /icons\/sipi-tab-light/,
    );
    const wordLines = await page.locator(".auth-form h1").evaluate((h) => {
      const r = document.createRange();
      r.selectNodeContents(h);
      r.setStart(h.firstChild!, 4);
      return r.getClientRects().length;
    });
    expect(wordLines).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  }
});
