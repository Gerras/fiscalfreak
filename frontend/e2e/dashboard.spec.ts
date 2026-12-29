import { expect, test } from "./fixtures";

test("open a month from Overview and filter spending by category", async ({ page }) => {
  await page.goto("/");
  const overview = page.getByRole("table", { name: "Monthly spending" });
  await expect(overview).toContainText("$93.00");
  // The fixture contains one month. Its SVG bar exercises the real chart click handler.
  await page.getByRole("tabpanel", { name: "Overview" }).locator(".recharts-bar-rectangle").click();

  const spending = page.getByRole("tabpanel", { name: "Spending" });
  await expect(spending).toContainText("13 of 13 transactions");
  await spending.getByRole("button", { name: /Groceries/ }).click();
  await expect(spending).toContainText("12 of 13 transactions · Net $78.00");
  const transactions = spending.getByRole("table", { name: "Transactions" });
  await expect(transactions.getByRole("row")).toHaveCount(13);
  await expect(transactions).toContainText("Corner Shop");
  await expect(transactions).not.toContainText("Video Club");
  await page.reload();
  await expect(spending.getByRole("combobox", { name: "category" })).toHaveValue("Groceries");
  await expect(spending).toContainText("12 of 13 transactions");
});

test("restore the sort, page, page size and visible columns after reload", async ({ page }) => {
  await page.goto("/#spending");
  const table = page.getByRole("table", { name: "Transactions" });
  const rows = table.getByRole("row");
  const size = page.getByRole("combobox", { name: "Transactions rows per page" });
  await expect(rows).toHaveCount(14);
  await size.selectOption("10");
  await expect(rows).toHaveCount(11);
  await table.getByRole("button", { name: "Amount" }).click();
  await expect(table.getByRole("columnheader", { name: "Amount" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toContainText("$3.00");
  await page.getByRole("button", { name: "Transactions columns" }).click();
  await page.getByRole("checkbox", { name: "Account" }).uncheck();
  await page.reload();
  await expect(size).toHaveValue("10");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toContainText("$3.00");
  await expect(rows.last()).toContainText("$1.00");
  await expect(table.getByRole("columnheader", { name: "Account" })).toHaveCount(0);
});

test("filter recurring services to active and reload", async ({ page }) => {
  await page.goto("/#budget");
  const services = page.getByRole("table", { name: "Recurring services" });
  const status = page.getByRole("combobox", { name: "Status" });
  await expect(services).toContainText("Old Radio");
  await status.selectOption("active");
  await expect(services).not.toContainText("Old Radio");
  await page.reload();
  await expect(status).toHaveValue("active");
  await expect(services).toContainText("Video Club");
  await expect(services).not.toContainText("Old Radio");
});

test("save the balance and a paid bill, then reopen the plan", async ({ page }) => {
  await page.goto("/#monthly");
  const history = page.getByRole("table", { name: "Monthly history" });
  const cash = page.getByRole("spinbutton", { name: "Chequing balance" });
  const paid = page.getByRole("checkbox", { name: "Rent Paid" });
  const remaining = page.getByRole("spinbutton", { name: "Rent Still due" });
  await history.getByRole("button", { name: /Jan/ }).click();
  await expect(cash).toHaveValue("2500.00");
  await expect(remaining).toHaveValue("1200.00");
  await cash.fill("3000");
  await paid.check();
  await expect(remaining).toHaveValue("0.00");
  await page.getByRole("button", { name: "Save on PC" }).click();
  await expect(page.getByText("Saved on PC")).toBeVisible();

  await page.reload();
  await history.getByRole("button", { name: /Jan/ }).click();
  await expect(cash).toHaveValue("3000.00");
  await expect(paid).toBeChecked();
  await expect(remaining).toHaveValue("0.00");
});

test("add a savings allocation and verify it survives reload", async ({ page }) => {
  await page.goto("/#savings");
  await page.getByRole("button", { name: "Add category" }).click();
  const name = page.getByRole("textbox", { name: "Category name" });
  await expect(name).toBeFocused();
  await name.fill("Travel");
  const amount = page.getByRole("spinbutton", { name: "Travel amount" });
  await amount.fill("150.25");
  await page.getByRole("button", { name: "Save on PC" }).click();
  await expect(page.getByText("Saved on PC")).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue("Travel");
  await expect(amount).toHaveValue("150.25");
  await expect(page.getByRole("definition").last()).toHaveText("$849.75");
});

test("use the mobile overflow menu and scroll a wide table locally", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "More dashboard sections" }).click();
  await page.getByRole("menuitem", { name: "Monthly" }).click();
  const table = page.getByRole("table", { name: "Monthly history" });
  await expect(table).toBeVisible();
  await expect(table).toContainText("Jan 2024");
  const scroll = table.locator("..");
  await scroll.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
