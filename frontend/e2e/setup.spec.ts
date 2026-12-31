import { expect, test } from "./fixtures";
import { Wizard } from "./pages/wizard";

test.use({ mode: "empty" });

test("the demo drills into fictional purchases and returns to the saved draft", async ({
  page,
}) => {
  const wizard = new Wizard(page);
  await wizard.startFromWelcome();
  await wizard.enterHousehold({ name: "Cedar House", month: "2027-03" });
  await wizard.addCashAccount({ name: "Wallet", openingBalance: "3." });

  const requests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/")) {
      requests.push(`${request.method()} ${path}`);
    }
  });
  await wizard.exploreDemo();
  await expect(wizard.demoTransactions).toContainText("Demo Media");
  await wizard.exitDemoAndResume();
  await expect(wizard.accountName).toHaveValue("Wallet");
  await expect(wizard.openingBalance).toHaveValue("3.");
  expect(requests).toEqual(["PUT /api/onboarding/draft", "GET /api/demo/dashboard"]);
});

test("browser Back and attempted dashboard navigation preserve edits until save and exit", async ({
  page,
}) => {
  const wizard = new Wizard(page);
  const month = "2027-03";

  await wizard.startFromWelcome({ withHistory: true });
  await wizard.firstMonth.fill(month);
  await expect(page.getByText("Unsaved edits")).toBeVisible();

  await wizard.tryBrowserBack();
  await expect(wizard.firstMonth).toHaveValue(month);

  await wizard.tryOpeningMonthly();
  await expect(wizard.firstMonth).toHaveValue(month);

  await wizard.saveAndResume();
  await expect(wizard.firstMonth).toHaveValue(month);
});

test("save and resume a household and its cash account on a narrow screen", async ({ page }) => {
  const wizard = new Wizard(page);
  const viewport = { width: 360, height: 740 };
  const account = { name: "Wallet", openingBalance: "3." };

  await wizard.startFromWelcome();
  await wizard.enterHousehold({ name: "Cedar House", month: "2027-03" });

  await page.setViewportSize(viewport);
  await wizard.addCashAccount(account);
  await wizard.saveAndResume({ reload: true });
  await expect(wizard.openingBalance).toHaveValue(account.openingBalance);
  await wizard.tryOpeningMonthly();
  await expect(wizard.openingBalance).toHaveValue(account.openingBalance);

  await wizard.finishBalance({ amount: "3.50", date: "2027-03-10" });
  await wizard.expectIncomeLayout(viewport.width);

  await wizard.backToAccounts();
  await expect(wizard.accountName).toHaveValue(account.name);
});
