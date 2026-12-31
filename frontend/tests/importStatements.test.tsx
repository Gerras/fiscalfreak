import { screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, expect, test } from "vitest";
import * as ImportDriver from "./importDriver";
import {
  createImportFile,
  createImportPreview,
  createImportResult,
  installImports,
  installMultipart,
} from "./importFixtures";
import {
  createBillDefaults,
  createBillMonth,
  createMonthlyData,
  createMonthlyPlan,
  createMonthlySnapshot,
  createStatement,
} from "./monthlyFixtures";
import { server } from "./server";

beforeAll(installMultipart);

test("a mixed import previews the matched PDF and refreshes Monthly without clearing a payment", async () => {
  const statement = createStatement({ card: "Visa", due: "2027-03-17", amount: 30000 });
  const pdf = createImportFile({
    name: "visa.pdf",
    rows: 0,
    accounts: [],
    start: null,
    end: null,
    statement,
  });
  installImports(createImportPreview({ files: [createImportFile(), pdf] }));
  const snapshot = createMonthlySnapshot({
    names: ["Visa"],
    billDefaults: [createBillDefaults({ card: true })],
    billMonths: {
      "2027-03": {
        0: createBillMonth({ amount: null, remaining: null, due: null, awaitingStatement: true }),
      },
    },
  });
  const data = createMonthlyData({
    snapshot,
    plans: { "2027-03": createMonthlyPlan({ plan: { "remaining-0": 12000 } }) },
  });
  server.use(
    http.get("/api/monthly", () => HttpResponse.json(data)),
    http.post("/api/imports/commit", () => {
      snapshot.statements = [{ ...statement, billIndex: 0 }];
      return HttpResponse.json(createImportResult({ statements: 1 }));
    }),
  );
  const { user, dialog, choose } = await ImportDriver.open("/#monthly");
  await choose([new File(["bank"], "bank.csv"), new File(["statement"], "visa.pdf")]);
  expect(await dialog.findByText("Visa · $300.00 CAD")).toBeVisible();
  expect(dialog.getByText("Payment due 2027-03-17")).toBeVisible();
  expect(dialog.getAllByText(/source rows/)).toHaveLength(1);
  await user.click(dialog.getByRole("button", { name: "Import 2 files" }));
  const results = await screen.findByRole("dialog", { name: "Import complete" });
  expect(within(results).getByText("Statements processed").parentElement).toHaveTextContent("1");
  await user.click(within(results).getByRole("button", { name: "Done" }));
  expect(screen.getByLabelText("Visa Full month")).toHaveValue(300);
  expect(screen.getByLabelText("Visa Still due")).toHaveValue(120);
});
