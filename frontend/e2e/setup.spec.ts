import { expect, test } from "./fixtures";

test.use({ mode: "empty" });

test("browser Back and attempted dashboard navigation preserve edits until save and exit", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Set up my household" }).click();
  await page.getByRole("button", { name: "Set up my household" }).click();
  const month = page.getByLabel("First planning month");
  await month.fill("2027-03");
  await expect(page.getByText("Unsaved edits")).toBeVisible();
  await page.goBack();
  await expect(page.getByText(/Use Save and exit/)).toBeVisible();
  await expect(page).toHaveURL(/#setup$/);
  await expect(month).toHaveValue("2027-03");
  await page.evaluate(() => {
    window.location.hash = "monthly";
  });
  await expect(page).toHaveURL(/#setup$/);
  await expect(month).toHaveValue("2027-03");
  await page.getByRole("button", { name: "Save and exit" }).click();
  await expect(page).toHaveURL(/#overview$/);
  await page.getByRole("link", { name: "Resume setup" }).click();
  await expect(month).toHaveValue("2027-03");
});

test("save and resume a household and its cash account on a narrow screen", async ({ page }) => {
  await page.goto("/#setup");
  await expect(page.getByRole("heading", { name: "Welcome to FiscalFreak" })).toBeVisible();
  const pose = page.locator('img[src^="/assets/setup-"]');
  await expect(pose).toHaveAttribute("src", "/assets/setup-welcome.svg");
  await page.getByRole("button", { name: "Set up my household" }).click();
  await expect(pose).toHaveAttribute("src", "/assets/setup-household.svg");
  await page.getByLabel("Household name").fill("Cedar House");
  await page.getByLabel("First planning month").fill("2027-03");
  const proceed = page.getByRole("button", { name: "Continue" });
  await proceed.click();
  await expect(pose).toHaveAttribute("src", "/assets/setup-accounts.svg");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByLabel("Account name").fill("Wallet");
  await page.getByLabel("Account type").selectOption("cash");
  await page.getByLabel("Opening balance").fill("3.");
  await page.getByRole("button", { name: "Save and exit" }).click();
  await expect(page.getByRole("link", { name: "Resume setup" })).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Resume setup" }).click();
  await expect(page.getByLabel("Opening balance")).toHaveValue("3.");
  await page.getByLabel("Opening balance").fill("3.50");
  await page.getByLabel("Balance date").fill("2027-03-10");
  await proceed.click();
  await expect(page.getByRole("heading", { name: "Income" })).toBeVisible();
  await expect(pose).toHaveAttribute("src", "/assets/setup-income.svg");
  await expect.poll(() => pose.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(205);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Account name")).toHaveValue("Wallet");
  await expect(pose).toHaveAttribute("src", "/assets/setup-accounts.svg");
});
