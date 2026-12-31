import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";

const setupPoses = {
  welcome: "/assets/setup-welcome.svg",
  household: "/assets/setup-household.svg",
  accounts: "/assets/setup-accounts.svg",
  income: "/assets/setup-income.svg",
};

/** Drive household setup through the same controls a user sees. */
export class Wizard {
  readonly firstMonth: Locator;
  readonly accountName: Locator;
  readonly openingBalance: Locator;
  readonly demoTransactions: Locator;

  private readonly pose: Locator;
  private readonly startButton: Locator;
  private readonly continueButton: Locator;

  constructor(private readonly page: Page) {
    this.firstMonth = page.getByLabel("First planning month");
    this.accountName = page.getByLabel("Account name");
    this.openingBalance = page.getByLabel("Opening balance");
    this.demoTransactions = page.getByRole("table", { name: "Transactions" });

    this.pose = page.locator('img[src^="/assets/setup-"]');
    this.startButton = page.getByRole("button", { name: "Set up my household" });
    this.continueButton = page.getByRole("button", { name: "Continue" });
  }

  /** Attempt browser Back and check that setup blocks the navigation with a warning. */
  async tryBrowserBack() {
    await test.step("Try browser Back with unsaved edits", async () => {
      await this.page.goBack();
      await expect(this.page.getByText(/Use Save and exit/)).toBeVisible();
      await expect(this.page).toHaveURL(/#setup$/);
    });
  }

  /** Request the Monthly route directly and wait for the gate to restore setup. */
  async tryOpeningMonthly() {
    await test.step("Try opening Monthly during setup", async () => {
      await this.page.evaluate(() => {
        window.location.hash = "monthly";
      });
      await expect(this.page).toHaveURL(/#setup$/);
      await expect(this.page.getByRole("tab", { name: "Monthly" })).toHaveCount(0);
    });
  }

  /** Start a new household and optionally seed a previous dashboard history entry. */
  async startFromWelcome({ withHistory = false } = {}) {
    await test.step("Start setup from the welcome screen", async () => {
      await this.page.goto("/#monthly");
      await expect(
        this.page.getByRole("heading", { name: "Welcome to FiscalFreak" }),
      ).toBeVisible();
      await expect(this.pose).toHaveAttribute("src", setupPoses.welcome);
      await expect(this.page).toHaveURL(/#setup$/);
      if (withHistory) {
        await this.page.evaluate(() => {
          history.replaceState(null, "", "#overview");
          history.pushState(null, "", "#setup");
        });
      }
      await this.startButton.click();
    });
  }

  /** Enter household details and submit them to reach Accounts. */
  async enterHousehold({ name, month }: { name: string; month: string }) {
    await test.step("Enter household details and continue to Accounts", async () => {
      await expect(this.pose).toHaveAttribute("src", setupPoses.household);
      await this.page.getByLabel("Household name").fill(name);
      await this.firstMonth.fill(month);
      await this.continueButton.click();
      await expect(this.pose).toHaveAttribute("src", setupPoses.accounts);
    });
  }

  /** Add a cash account, allowing an unfinished amount to be saved as draft text. */
  async addCashAccount({ name, openingBalance }: { name: string; openingBalance: string }) {
    await test.step("Add a cash account", async () => {
      await this.page.getByRole("button", { name: "Add account" }).click();
      await this.accountName.fill(name);
      await this.page.getByLabel("Account type").selectOption({ label: "Cash" });
      await this.openingBalance.fill(openingBalance);
    });
  }

  /** Explore a fictional spending period from the saved welcome screen. */
  async exploreDemo() {
    await test.step("Open the demo and drill into a month", async () => {
      await this.page.getByRole("button", { name: "Save and exit" }).click();
      await this.page.getByRole("button", { name: "Explore demo" }).click();
      await expect(this.page.getByText("Demo mode")).toBeVisible();
      await this.page
        .getByRole("button", { name: /View spending for/ })
        .last()
        .click();
    });
  }

  /** Return from the preview and resume the saved setup page. */
  async exitDemoAndResume() {
    await test.step("Exit demo and resume setup", async () => {
      await this.page.getByRole("button", { name: "Exit demo" }).click();
      await expect(this.page).toHaveURL(/#setup$/);
      await this.page.getByRole("button", { name: "Resume setup" }).click();
    });
  }

  /** Resume from the saved welcome screen or reload a direct dashboard link. */
  async saveAndResume({ reload = false } = {}) {
    const title = reload ? "Save, reload and resume setup" : "Save and resume setup";
    await test.step(title, async () => {
      await this.page.getByRole("button", { name: "Save and exit" }).click();
      const resume = this.page.getByRole("button", { name: "Resume setup" });
      await expect(resume).toBeVisible();
      await this.tryOpeningMonthly();
      await expect(resume).toBeVisible();
      if (reload) {
        await this.page.evaluate(() => history.replaceState(null, "", "#monthly"));
        await this.page.reload();
        await expect(this.page).toHaveURL(/#setup$/);
      } else {
        await resume.click();
      }
      await expect(this.page.getByRole("button", { name: "Save and exit" })).toBeVisible();
    });
  }

  /** Complete the dated balance and submit the accounts page. */
  async finishBalance({ amount, date }: { amount: string; date: string }) {
    await test.step("Finish the opening balance and continue to Income", async () => {
      await this.openingBalance.fill(amount);
      await this.page.getByLabel("Balance date").fill(date);
      await this.continueButton.click();
    });
  }

  /** Check that the Income illustration loads and that the page fits the viewport. */
  async expectIncomeLayout(widthPx: number) {
    await test.step("Check the Income illustration and page width", async () => {
      await expect(this.page.getByRole("heading", { name: "Income" })).toBeVisible();
      await expect(this.pose).toHaveAttribute("src", setupPoses.income);
      await expect
        .poll(() => this.pose.evaluate((img) => (img as HTMLImageElement).naturalWidth))
        .toBe(205);
      const pageWidthPx = await this.page.evaluate(() => document.documentElement.scrollWidth);
      expect(pageWidthPx).toBeLessThanOrEqual(widthPx);
    });
  }

  /** Use the wizard's Back button and wait for the Accounts page. */
  async backToAccounts() {
    await test.step("Return to Accounts", async () => {
      await this.page.getByRole("button", { name: "Back" }).click();
      await expect(this.pose).toHaveAttribute("src", setupPoses.accounts);
    });
  }
}
