import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, expect, test } from "vitest";
import { dashboard, market, page, period, summary } from "./fixtures";
import * as ImportDriver from "./importDriver";
import {
  createImportFile,
  createImportPreview,
  createImportResult,
  installImports,
  installMultipart,
} from "./importFixtures";
import { server } from "./server";

beforeAll(installMultipart);

test("removing a rejected CSV rechecks the remaining files before confirmation", async () => {
  const bank = createImportFile({ explicit: true });
  const old = createImportFile({ name: "old.csv", status: "error", error: "Unknown account." });
  const { selections, commits } = installImports(
    createImportPreview({ files: [bank, old] }),
    createImportPreview({ token: "updated", files: [bank] }),
  );
  const { user, dialog, choose } = await ImportDriver.open();
  await choose([new File(["bank"], "bank.csv"), new File(["old"], "old.csv")]);
  expect(await dialog.findByRole("alert")).toHaveTextContent("Unknown account.");
  expect(dialog.getByText(/Everyday/)).toHaveTextContent("2 source rows");
  expect(dialog.getByText(/Export range/)).toHaveTextContent("2026-01-05 – 2026-01-10");
  expect(dialog.getByRole("button", { name: "Import" })).toBeDisabled();
  await user.click(dialog.getByRole("button", { name: "Remove old.csv" }));
  await user.click(await dialog.findByRole("button", { name: "Import 1 file" }));
  expect(await screen.findByRole("dialog", { name: "Import complete" })).toBeVisible();
  expect(selections[0].getAll("files")).toMatchObject([{ name: "bank.csv" }, { name: "old.csv" }]);
  expect(selections[1].getAll("files")).toMatchObject([{ name: "bank.csv" }]);
  expect(commits[0].getAll("files")).toMatchObject([{ name: "bank.csv" }]);
  expect(commits[0].get("token")).toBe("updated");
});

test("dropping a new file onto a duplicate-only batch enables confirmation without importing", async () => {
  const duplicate = createImportFile({ status: "duplicate" });
  const fresh = createImportFile({ name: "card.csv", accounts: ["Visa", "Shared card"] });
  const { selections, commits } = installImports(
    createImportPreview({ files: [duplicate] }),
    createImportPreview({ files: [duplicate, fresh] }),
  );
  const { user, trigger, dialog, choose } = await ImportDriver.open();
  await choose([new File(["bank"], "bank.csv")]);
  expect(await dialog.findByText("Already imported")).toBeVisible();
  expect(dialog.getByRole("button", { name: "Import" })).toBeDisabled();
  const target = dialog.getByText(/Drag and drop/);
  const dataTransfer = { types: ["Files"], files: [new File(["card"], "card.csv")] };
  expect(fireEvent.dragOver(target, { dataTransfer })).toBe(false);
  expect(fireEvent.drop(target, { dataTransfer })).toBe(false);
  expect(await dialog.findByText(/Visa, Shared card/)).toBeVisible();
  expect(selections[1].getAll("files")).toMatchObject([{ name: "bank.csv" }, { name: "card.csv" }]);
  expect(commits).toHaveLength(0);
  expect(dialog.getAllByText(/Observed dates/)).toHaveLength(2);
  expect(dialog.getByRole("button", { name: "Import 1 file" })).toBeEnabled();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.click(trigger);
  expect(await screen.findByLabelText("Browse files")).toBeEnabled();
  expect(screen.queryByText("bank.csv")).not.toBeInTheDocument();
});

test("a failed preview can be retried with the same selection", async () => {
  const { selections } = installImports();
  server.use(
    http.post(
      "/api/imports/preview",
      () => HttpResponse.json({ detail: "Household busy." }, { status: 409 }),
      { once: true },
    ),
  );
  const { user, dialog, choose } = await ImportDriver.open();
  await choose([new File(["bank"], "bank.csv")]);
  expect(await dialog.findByRole("alert")).toHaveTextContent("Household busy.");
  await user.click(dialog.getByRole("button", { name: "Retry preview" }));
  expect(await dialog.findByRole("button", { name: "Import 1 file" })).toBeEnabled();
  expect(selections[0].get("files")).toMatchObject({ name: "bank.csv" });
});

test("a stale confirmation shows a new account match and requires another click", async () => {
  const { commits } = installImports(
    createImportPreview(),
    createImportPreview({
      token: "second",
      files: [createImportFile({ accounts: ["New account"] })],
    }),
  );
  server.use(
    http.post(
      "/api/imports/commit",
      () => HttpResponse.json({ detail: "Stale." }, { status: 409 }),
      { once: true },
    ),
  );
  const { user, dialog, choose } = await ImportDriver.open();
  await choose([new File(["bank"], "bank.csv")]);
  await user.click(await dialog.findByRole("button", { name: "Import 1 file" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("confirm again");
  expect(dialog.getByText(/New account/)).toBeVisible();
  expect(commits).toHaveLength(0);
  await user.click(dialog.getByRole("button", { name: "Import 1 file" }));
  expect(await screen.findByRole("dialog", { name: "Import complete" })).toBeVisible();
  expect(commits[0].get("token")).toBe("second");
});

test("a rejected commit keeps the approved batch available for retry", async () => {
  const { commits } = installImports();
  server.use(
    http.post(
      "/api/imports/commit",
      () => HttpResponse.json({ detail: "Save failed." }, { status: 503 }),
      { once: true },
    ),
  );
  const { user, dialog, choose } = await ImportDriver.open();
  await choose([new File(["bank"], "bank.csv")]);
  await user.click(await dialog.findByRole("button", { name: "Import 1 file" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("Save failed.");
  await user.click(dialog.getByRole("button", { name: "Import 1 file" }));
  expect(await screen.findByRole("dialog", { name: "Import complete" })).toBeVisible();
  expect(commits[0].get("token")).toBe("first");
});

test("a double click commits once and refreshes the selected spending report", async () => {
  const duplicate = createImportFile({ status: "duplicate", name: "old.csv" });
  const { commits } = installImports(
    createImportPreview({ files: [createImportFile(), duplicate] }),
  );
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.post("/api/imports/commit", async ({ request }) => {
      commits.push(await request.formData());
      await gate;
      const newPeriod = period({ total: 4200, categories: { Groceries: 4200 } });
      const purchase = { ...market, merchant: "Bakery", amount: 4200 };
      server.use(
        http.get("/api/dashboard", () =>
          HttpResponse.json({ ...dashboard, periods: { "2026-01": newPeriod }, review_count: 2 }),
        ),
        http.get("/api/spending/summary", () =>
          HttpResponse.json({ ...summary, largest: purchase }),
        ),
        http.get("/api/spending/transactions", () => HttpResponse.json(page([purchase]))),
      );
      return HttpResponse.json(createImportResult({ skipped: 1 }));
    }),
  );
  const { user, dialog, choose } = await ImportDriver.open(
    "/?month=2026-01&category=Groceries#spending",
  );
  await choose([new File(["bank"], "bank.csv"), new File(["old"], "old.csv")]);
  await user.dblClick(await dialog.findByRole("button", { name: "Import 1 file" }));
  await user.keyboard("{Escape}");
  expect(dialog.getByRole("button", { name: "Importing…" })).toBeDisabled();
  expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  release();
  const results = within(await screen.findByRole("dialog", { name: "Import complete" }));
  expect(results.getByText("CSV files imported").parentElement).toHaveTextContent("1");
  expect(results.getByText("Files skipped").parentElement).toHaveTextContent("1");
  expect(results.getByText("Transactions to review").parentElement).toHaveTextContent("2");
  expect(commits).toHaveLength(1);
  await user.click(results.getByRole("button", { name: "Done" }));
  const transactions = screen.getByRole("table", { name: "Transactions" });
  expect(await within(transactions).findByText("Bakery")).toBeVisible();
  expect(screen.getByRole("combobox", { name: "category" })).toHaveValue("Groceries");
});

test("reviewing the results opens the current queue and updated count", async () => {
  installImports();
  server.use(
    http.post("/api/imports/commit", () => {
      server.use(
        http.get("/api/dashboard", () => HttpResponse.json({ ...dashboard, review_count: 2 })),
      );
      return HttpResponse.json(createImportResult());
    }),
  );
  const { user, dialog, choose } = await ImportDriver.open();
  await choose([new File(["bank"], "bank.csv")]);
  await user.click(await dialog.findByRole("button", { name: "Import 1 file" }));
  await user.click(await screen.findByRole("button", { name: "Review transactions" }));
  expect(await screen.findByRole("tab", { name: "Review (2)" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(await screen.findByRole("table", { name: "Needs review" })).toHaveTextContent(
    "Mystery charge",
  );
});
