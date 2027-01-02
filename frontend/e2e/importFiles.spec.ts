import { expect, test } from "./fixtures";
import { ImportFiles } from "./pages/importFiles";
import { statementPdf } from "./statementPdf";

test.use({ mode: "imports" });

test("remove a rejected CSV, import the rest and recognize the same files after reload", async ({
  page,
}) => {
  const files = new ImportFiles(page);
  const batch = {
    "Ultimate_Package_5678_march.csv": [
      "Filter,Date,Type of Transaction,Amount,Balance,Description,Sub-description",
      '"From date=2027-03-01, To date=2027-03-31",2027-03-15,Debit,-10.00,2990.00,Purchase,Books',
    ].join("\n"),
    "market.csv":
      "date,account,merchant,amount,status,kind\n2027-03-11,bank,Maple Market,15.25,posted,expense",
  };
  await page.goto("/#monthly");
  await expect(files.balance).toHaveValue("3000.00");
  await files.select({ ...batch, "old.csv": "invalid,header\n1,2" });
  await expect(files.dialog.getByRole("alert")).toBeVisible();
  await expect(files.confirm).toBeDisabled();
  await files.dialog.getByRole("button", { name: "Remove old.csv" }).click();
  await expect(files.dialog).toContainText("Everyday •••• 5678");
  await expect(files.dialog).toContainText("Export range · 2027-03-01 – 2027-03-31");
  await expect(files.dialog).toContainText("Observed dates · 2027-03-11");
  await files.commit(2);
  await files.dialog.getByRole("button", { name: "Review transactions" }).click();
  await expect(page.getByRole("table", { name: "Needs attention" })).toContainText("$15.25");
  await page.getByRole("tab", { name: "Monthly" }).click();
  await expect(files.balance).toHaveValue("2990.00");
  await expect(page.getByRole("spinbutton", { name: "Visa Still due" })).toHaveValue("");
  await page.getByRole("tab", { name: "Spending" }).click();
  await expect(files.transactions).toContainText("$15.25");
  await expect(files.transactions).toContainText("$10.00");
  await expect(page.getByRole("tabpanel", { name: "Spending" })).toContainText("Net $25.25");

  await page.reload();
  await files.select(batch);
  await expect(files.dialog.getByText("Already imported")).toHaveCount(2);
  await expect(files.confirm).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(files.transactions.getByRole("row")).toHaveCount(3);
  await expect(page.getByRole("tabpanel", { name: "Spending" })).toContainText("Net $25.25");
  await page.getByRole("tab", { name: "Monthly" }).click();
  await expect(files.balance).toHaveValue("2990.00");
});

test("a mixed batch fills the card bill once and adds only the CSV purchase to Spending", async ({
  page,
}) => {
  const files = new ImportFiles(page);
  const batch = {
    "purchases.csv":
      "date,account,merchant,amount,status,kind\n2027-03-11,visa,Maple Market,15.25,posted,expense",
    "visa.pdf": statementPdf(
      "Scotia Momentum Visa Infinite XXXX 1234 Payment Due Date Mar 17, 2027 New Balance $300.00",
    ),
  };
  await page.goto("/#monthly");
  const amount = page.getByRole("spinbutton", { name: "Visa Full month" });
  const remaining = page.getByRole("spinbutton", { name: "Visa Still due" });
  await expect(remaining).toHaveValue("");
  await files.select(batch);
  await expect(files.dialog).toContainText("Visa · $300.00 CAD");
  await expect(files.dialog).toContainText("Payment due 2027-03-17");
  await files.commit(2);
  await expect(files.dialog.getByText("Statements processed").locator("..")).toContainText("1");
  await files.dialog.getByRole("button", { name: "Done" }).click();
  await expect(amount).toHaveValue("300.00");
  await expect(remaining).toHaveValue("300.00");
  await expect(page.getByText("Statement · due 2027-03-17")).toBeVisible();
  await remaining.fill("120");
  await page.getByRole("button", { name: "Save on PC" }).click();
  await expect(page.getByText("Saved on PC")).toBeVisible();

  await page.getByRole("tab", { name: "Spending" }).click();
  const spending = page.getByRole("tabpanel", { name: "Spending" });
  await expect(spending).toContainText("1 of 1 transactions · Net $15.25");
  await page.reload();
  await files.select(batch);
  await expect(files.dialog.getByText("Already imported")).toHaveCount(2);
  await expect(files.confirm).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(spending).toContainText("1 of 1 transactions · Net $15.25");
  await page.getByRole("tab", { name: "Monthly" }).click();
  await expect(amount).toHaveValue("300.00");
  await expect(remaining).toHaveValue("120.00");
});
