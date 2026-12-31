import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";

/** Drive the native picker and the confirmation step on a household dashboard. */
export class ImportFiles {
  readonly dialog: Locator;
  readonly confirm: Locator;
  readonly transactions: Locator;
  readonly balance: Locator;

  constructor(private readonly page: Page) {
    this.dialog = page.getByRole("dialog");
    this.confirm = this.dialog.getByRole("button", { name: /^Import/ });
    this.transactions = page.getByRole("table", { name: "Transactions" });
    this.balance = page.getByRole("spinbutton", { name: "Spending cash" });
  }

  /** Submit fictional CSV bytes through the picker without creating local bank exports. */
  async select(files: Record<string, string>) {
    await test.step("Choose CSV files and wait for their preview", async () => {
      await this.page.getByRole("button", { name: "Import files" }).click();
      await this.dialog.getByLabel("Browse files").setInputFiles(
        Object.entries(files).map(([name, text]) => ({
          name,
          mimeType: "text/csv",
          buffer: Buffer.from(text),
        })),
      );
      await expect(this.dialog.getByText("Checking files…")).toBeHidden();
    });
  }

  /** Confirm the visible selection and wait for the result. */
  async commit(count: number) {
    await test.step("Approve the preview and check the import result", async () => {
      await expect(this.confirm).toHaveText(`Import ${count} file${count === 1 ? "" : "s"}`);
      await this.confirm.click();
      await expect(this.dialog.getByRole("heading", { name: "Import complete" })).toBeVisible();
    });
  }
}
