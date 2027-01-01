import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";

/** Edit a completed plan through the dashboard's Settings screen. */
export class Settings {
  readonly reserve: Locator;
  readonly monthlyReserve: Locator;
  readonly accountName: Locator;
  readonly funding: Locator;
  readonly card: Locator;
  readonly remaining: Locator;

  constructor(private readonly page: Page) {
    this.reserve = page.getByLabel("Cash reserve");
    this.monthlyReserve = page.getByRole("spinbutton", { name: "Reserve to keep" });
    this.accountName = page.getByRole("group", { name: "Account 1" }).getByLabel("Account name");
    this.funding = page.getByLabel("Funding account");
    this.card = page.getByRole("checkbox", { name: "Maple Visa" });
    this.remaining = page.getByRole("spinbutton", { name: "Visa Still due" });
  }

  /** Rename the existing spending account in place. */
  async renameSpendingAccount(name: string) {
    await test.step("Rename the imported spending account", async () => {
      await this.page.getByRole("tab", { name: "Settings" }).click();
      await this.page.getByRole("button", { name: "Edit Accounts" }).click();
      await this.accountName.fill(name);
      await this.page.getByRole("button", { name: "Save changes" }).click();
      await expect(this.page.getByText("Accounts saved.")).toBeVisible();
    });
  }

  /** Reopen the saved statement after a reload to inspect both account links. */
  async reopenStatement() {
    await test.step("Reopen the linked statement after reloading", async () => {
      await this.page.reload();
      await this.page.getByRole("tab", { name: "Settings" }).click();
      await this.page.getByRole("button", { name: "Edit Bills and obligations" }).click();
    });
  }

  /** Return to Monthly without changing the statement. */
  async openMonthly() {
    await test.step("Check the outstanding payment on Monthly", async () => {
      await this.page.getByRole("button", { name: "Cancel" }).click();
      await this.page.getByRole("tab", { name: "Monthly" }).click();
    });
  }

  /** Open Settings from the narrow dashboard and select the savings section. */
  async openSavings() {
    await test.step("Open Savings and reserve from the dashboard menu", async () => {
      await this.page.setViewportSize({ width: 390, height: 844 });
      await this.page.getByRole("button", { name: "More dashboard sections" }).click();
      await this.page.getByRole("menuitem", { name: "Settings" }).click();
      await this.page.getByRole("button", { name: "Edit Savings and reserve" }).click();
    });
  }

  /** Save a new reserve and open the Monthly view on the same dashboard. */
  async saveReserve(amount: string) {
    await test.step("Save the new reserve and check the Monthly plan", async () => {
      await this.reserve.fill(amount);
      await this.page.getByRole("button", { name: "Save changes" }).click();
      await expect(this.page.getByText("Savings and reserve saved.")).toBeVisible();
      await this.page.getByRole("button", { name: "More dashboard sections" }).click();
      await this.page.getByRole("menuitem", { name: "Monthly" }).click();
    });
  }
}
