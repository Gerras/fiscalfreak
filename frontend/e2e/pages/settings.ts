import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";

/** Edit a completed plan through the dashboard's Settings screen. */
export class Settings {
  readonly reserve: Locator;
  readonly monthlyReserve: Locator;

  constructor(private readonly page: Page) {
    this.reserve = page.getByLabel("Cash reserve");
    this.monthlyReserve = page.getByRole("spinbutton", { name: "Reserve to keep" });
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
