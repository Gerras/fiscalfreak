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

  /** Choose fictional transaction CSVs and statements through the same picker. */
  async select(files: Record<string, string | Buffer>) {
    await test.step("Choose files and wait for their preview", async () => {
      await this.page.getByRole("button", { name: "Import files" }).click();
      await this.dialog.getByLabel("Browse files").setInputFiles(
        Object.entries(files).map(([name, content]) => ({
          name,
          mimeType: name.endsWith(".pdf") ? "application/pdf" : "text/csv",
          buffer: typeof content === "string" ? Buffer.from(content) : content,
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
