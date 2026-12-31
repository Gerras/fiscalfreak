import type { Browser, Page } from "@playwright/test";
import { expect, restrictToServer, test } from "../fixtures";

/** Drive the first monthly plan with the household from the onboarding walkthrough. */
export class Plan {
  constructor(private readonly page: Page) {}

  /** Continue only after the preceding visible controls are complete. */
  private async next() {
    await this.page.getByRole("button", { name: "Continue" }).click();
  }

  /** Set up dated opening balances, including savings held outside spending cash. */
  async enterAccounts({ cash, savings, date }: { cash: string; savings: string; date: string }) {
    await test.step("Add chequing, a card and separate savings", async () => {
      const accounts = [
        { name: "Everyday", type: "Chequing", balance: cash },
        { name: "Maple Visa", type: "Credit card" },
        { name: "Rainy day", type: "Savings", balance: savings },
      ];
      for (const [index, account] of accounts.entries()) {
        await this.page.getByRole("button", { name: "Add account" }).click();
        const row = this.page.getByRole("group", { name: `Account ${index + 1}` });
        await row.getByLabel("Account name").fill(account.name);
        await row.getByLabel("Account type").selectOption({ label: account.type });
        if (account.balance) {
          await row.getByLabel("Opening balance").fill(account.balance);
          await row.getByLabel("Balance date").fill(date);
        }
      }
      await this.next();
    });
  }

  /** Schedule two deposits without changing the opening balance. */
  async enterTwiceMonthlyPay(amount: string) {
    await test.step("Schedule pay on the 15th and final day", async () => {
      await this.page.getByRole("button", { name: "Add income source" }).click();
      await this.page.getByLabel("Source", { exact: true }).fill("Salary");
      await this.page.getByLabel("Take-home pay").fill(amount);
      await this.page.getByLabel("Deposit account").selectOption({ label: "Everyday" });
      await this.page.getByLabel("Pay schedule").selectOption({ label: "Twice monthly" });
      await this.page.getByLabel(/^Pay day/).selectOption("15");
      await this.page.getByLabel("Second pay day").selectOption("31");
      await this.next();
      await expect(this.page.getByRole("heading", { name: "Bills and obligations" })).toBeVisible();
    });
  }

  /** Record known balances and explicitly leave the card statement unknown. */
  async enterBills({ rent, internet }: { rent: string; internet: string }) {
    await test.step("Add Rent, Internet and an outstanding statement", async () => {
      const bills = [
        { name: "Rent", amount: rent, due: "2027-03-12" },
        { name: "Internet", amount: internet, due: "2027-03-18" },
      ];
      for (const [index, bill] of bills.entries()) {
        await this.page.getByRole("button", { name: "Add bill" }).click();
        const row = this.page.getByRole("group", { name: `Bill ${index + 1}` });
        await row.getByLabel("Bill name").fill(bill.name);
        await row.getByLabel("Funding account").selectOption({ label: "Everyday" });
        await row.getByLabel("Frequency").selectOption({ label: "Monthly" });
        await row.getByLabel("Full amount (CAD)").fill(bill.amount);
        await row.getByLabel("Due date").fill(bill.due);
        await row.getByRole("radio", { name: "Unpaid" }).check();
      }
      await this.page.getByRole("button", { name: "Add statement for Maple Visa" }).click();
      const card = this.page.getByRole("group", { name: "Bill 3" });
      await card.getByLabel("Funding account").selectOption({ label: "Everyday" });
      await card.getByLabel("Awaiting statement").check();
      await this.next();
    });
  }

  /** Share one cost with a bill and charge another to the card. */
  async linkInternetAndAddCardService(amount: string) {
    await test.step("Link Internet and charge Orchard TV to Maple Visa", async () => {
      const add = this.page.getByRole("button", { name: "Add service" });
      await add.click();
      await this.page.getByLabel("Service name").fill("Internet");
      await this.page
        .getByLabel("Already entered under Bills?")
        .selectOption({ label: "Internet" });
      await add.click();
      const service = this.page.getByRole("group", { name: "Service 2" });
      await service.getByLabel("Service name").fill("Orchard TV");
      await service.getByLabel("Payment account").selectOption({ label: "Maple Visa" });
      await service.getByLabel("Frequency").selectOption({ label: "Monthly" });
      await service.getByLabel("Full amount (CAD)").fill(amount);
      await this.next();
    });
  }

  /** Enter a planned contribution separately from the current savings balance. */
  async enterSavings({ contribution, reserve }: { contribution: string; reserve: string }) {
    await test.step("Plan a savings transfer and leave a cash reserve", async () => {
      await this.page.getByLabel("These savings balances are correct").check();
      await this.page.getByRole("button", { name: "Add savings transfer" }).click();
      await this.page.getByLabel("What are you saving for?").fill("Emergency fund");
      await this.page.getByLabel("From account").selectOption({ label: "Everyday" });
      await this.page.getByLabel("To account").selectOption({ label: "Rainy day" });
      await this.page.getByRole("button", { name: "Open calendar" }).click();
      await this.page.getByRole("button", { name: "March 20, 2027" }).click();
      await this.page.getByLabel("Cash reserve").fill(reserve);
      await this.submitTransfer(contribution);
    });
  }

  /** Keep the full transfer outstanding when changing the amount. */
  private async submitTransfer(amount: string) {
    await this.page.getByLabel("Total to save").fill(amount);
    await this.page.getByLabel("Still to transfer").fill(amount);
    await this.next();
  }

  /** Check that the amounts reconcile and unknown bills still require acknowledgement. */
  async expectReview({ forecast, savings }: { forecast: string; savings: string }) {
    await test.step("Verify forecast, cash and incomplete statement warning", async () => {
      await expect(this.page.getByRole("heading", { name: "Review your plan" })).toBeVisible();
      const amounts = {
        "Expected income": "$5,000.00",
        "Planned costs": "$1,600.00",
        "Planned savings": savings,
        "Forecast after costs and savings": forecast,
        "Spending cash": "$3,000.00",
        "Known bills still due": "$1,580.00",
        "Savings still to transfer": savings,
        "Cash reserve": "$500.00",
        "Cash after bills and reserve": "Incomplete",
      };
      for (const [label, value] of Object.entries(amounts)) {
        const row = this.page
          .locator("dl > div")
          .filter({ has: this.page.getByText(label, { exact: true }) });
        await expect(row.getByRole("definition")).toHaveText(value);
      }
      await expect(this.page.getByRole("button", { name: "Finish setup" })).toBeDisabled();
    });
  }

  /** Edit after acknowledging so the revised plan needs a fresh confirmation. */
  async reviseContribution(amount: string) {
    await test.step("Edit the contribution from review", async () => {
      await this.page.getByRole("checkbox", { name: /I understand/ }).check();
      await this.page.getByRole("button", { name: "Edit savings" }).click();
      await this.submitTransfer(amount);
    });
  }

  /** Complete setup using the reviewed revision. */
  async acknowledgeAndFinish() {
    await test.step("Acknowledge the missing statement and finish", async () => {
      await this.page.getByRole("checkbox", { name: /I understand/ }).check();
      await this.page.getByRole("button", { name: "Finish setup" }).click();
      await expect(this.page.getByRole("heading", { name: "Your plan is saved" })).toBeVisible();
      await this.page.getByRole("button", { name: "Open dashboard" }).click();
    });
  }

  /** Verify that planned services appear without any fictional purchases. */
  async expectDashboard(budget: string) {
    await expect(this.page.getByRole("article").filter({ hasText: "Net spending" })).toContainText(
      "No transactions",
    );
    await expect(
      this.page.getByRole("article").filter({ hasText: "Recurring budget" }),
    ).toContainText(budget);
    await expect(
      this.page.getByRole("link", { name: /Resume setup|Set up my household/ }),
    ).toHaveCount(0);
  }

  /** Open the editor before reloading to catch stale drafts from the pre-setup dashboard. */
  async expectOpeningSavings(balance: string) {
    await this.page.getByRole("tab", { name: "Savings & Investments" }).click();
    await expect(this.page.getByRole("spinbutton", { name: "Rainy day amount" })).toHaveValue(
      balance,
    );
  }

  /** Request setup in a fresh context and close it after checking the saved dashboard. */
  static async reopenDashboard(
    browser: Browser,
    serverOrigin: string,
    check: (page: Page) => Promise<void>,
  ) {
    await test.step("Reopen the saved plan in a fresh browser context", async () => {
      const context = await browser.newContext({ baseURL: serverOrigin, serviceWorkers: "block" });
      try {
        await restrictToServer(context, serverOrigin);
        const page = await context.newPage();
        await page.goto("/#setup");
        await check(page);
      } finally {
        await context.close();
      }
    });
  }
}
