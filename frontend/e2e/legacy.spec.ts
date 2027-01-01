import { expect, test } from "./fixtures";
import { Settings } from "./pages/settings";

test.use({ mode: "legacy" });

test("renaming an imported account preserves its statement links and outstanding amount", async ({
  page,
}) => {
  const settings = new Settings(page);
  await page.goto("/#monthly");
  await expect(settings.remaining).toHaveValue("120.00");
  await settings.renameSpendingAccount("Daily cash");
  await settings.reopenStatement();
  await expect(settings.funding).toHaveValue("bank:****5678");
  await expect(settings.funding.locator("option:checked")).toHaveText("Daily cash");
  await expect(settings.card).toBeChecked();
  await settings.openMonthly();
  await expect(settings.remaining).toHaveValue("120.00");
  await expect(page.getByRole("spinbutton", { name: "Old club Full month" })).toHaveCount(0);
});
