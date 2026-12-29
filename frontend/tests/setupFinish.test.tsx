import { screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test } from "vitest";
import type {
  FinishedPlan,
  FinishRequest,
  OnboardingReview,
  OnboardingState,
  ReviewIssue,
} from "../src/api/generated";
import { bank, button, openPlan } from "./planEditor";
import { renderPage } from "./render";
import { server } from "./server";

/** Serve a synthetic shortfall and capture the revisions approved by the user. */
function installReview() {
  const requests: FinishRequest[] = [];
  server.use(
    http.get("/api/onboarding/review", ({ request }) => {
      const revision = Number(new URL(request.url).searchParams.get("revision"));
      return HttpResponse.json({
        revision,
        month: "2027-03",
        income: [],
        costs: [],
        obligations: [],
        accounts: {
          bank: {
            spending: true,
            verified: true,
            balance_cents: 300000,
            as_of: "2027-03-10",
            known_remaining_cents: 0,
            available_cents: 300000,
            shortfall_cents: 0,
          },
        },
        income_cents: 0,
        costs_cents: 0,
        planned_savings_cents: 0,
        forecast_cents: 0,
        balance_cents: 300000,
        reserve_cents: 350000,
        known_bills_cents: 0,
        known_remaining_bills_cents: 0,
        remaining_savings_cents: 0,
        available_cents: -50000,
        shortfall_cents: 50000,
        awaiting_statements: [],
        requires_acknowledgement: true,
      } satisfies OnboardingReview);
    }),
    http.put("/api/onboarding/finish", async ({ request }) => {
      requests.push((await request.json()) as FinishRequest);
      if (requests.length === 1) {
        return HttpResponse.json({ detail: "Busy" }, { status: 503 });
      }
      return HttpResponse.json({
        name: "Cedar",
        accounts: 1,
        bills: 0,
        services: 0,
        awaiting_statements: 0,
      } satisfies FinishedPlan);
    }),
  );
  return requests;
}

/** Answer all three sections without inventing obligations. */
async function openSavings(accounts = [bank]) {
  const { user, saves } = await openPlan(accounts);
  for (const label of ["No income", "No bills", "No recurring services"]) {
    await user.click(await screen.findByLabelText(label));
    await user.click(button("Continue"));
  }
  await screen.findByLabelText("Existing savings");
  return { user, saves };
}

test("confirm balances and reject unfinished or excessive amounts before review", async () => {
  const { user, saves } = await openSavings([
    bank,
    { ...bank, name: "Nest", id: "nest", kind: "savings", spending: false, balance: "1200" },
  ]);
  expect(screen.getByText(/Nest · \$1,200.00/)).toBeVisible();
  await user.click(button("Continue"));
  expect(screen.getByLabelText("Existing savings")).toHaveFocus();
  await user.selectOptions(screen.getByLabelText("Existing savings"), "listed");
  await user.click(button("Add contribution"));
  await user.type(screen.getByLabelText("Contribution name"), "Save");
  await user.selectOptions(screen.getByLabelText("From account"), "bank");
  await user.selectOptions(screen.getByLabelText(/To account/), "nest");
  await user.type(screen.getByLabelText(/Transfer date/), "2027-03-20");
  await user.type(screen.getByLabelText(/Planned amount/), "200");
  const remaining = screen.getByLabelText(/Still to transfer/);
  await user.type(remaining, "201");
  await user.click(button("Continue"));
  expect(remaining).toHaveFocus();
  await user.clear(remaining);
  await user.type(remaining, "0");
  const reserve = screen.getByLabelText(/Cash reserve/);
  await user.type(reserve, "3.");
  await user.click(button("Continue"));
  expect(reserve).toHaveFocus();
  await user.click(button("Save and exit"));
  await user.click(await screen.findByRole("link", { name: "Resume setup" }));
  expect(await screen.findByLabelText(/Cash reserve/)).toHaveValue("3.");
  expect(saves.at(-1)?.draft.savings).toMatchObject({
    existing: "listed",
    reserve: "3.",
    rows: [{ sourceId: "bank", destinationId: "nest", remaining: "0" }],
  });
});

test("acknowledgement belongs to one review and retry submits only once", async () => {
  const requests = installReview();
  const { user, saves } = await openSavings();
  await user.selectOptions(screen.getByLabelText("Existing savings"), "none");
  await user.click(screen.getByLabelText("No planned contributions"));
  await user.type(screen.getByLabelText(/Cash reserve/), "3500");
  await user.click(button("Continue"));
  expect(await screen.findByText("Cash shortfall of $500.00")).toBeVisible();
  expect(button("Finish setup")).toBeDisabled();
  await user.click(screen.getByLabelText(/I understand/));
  await user.click(button("Edit savings"));
  await user.clear(await screen.findByLabelText(/Cash reserve/));
  await user.type(screen.getByLabelText(/Cash reserve/), "3500.00");
  await user.click(button("Continue"));
  const acknowledgement = await screen.findByLabelText(/I understand/);
  expect(acknowledgement).not.toBeChecked();
  expect(button("Finish setup")).toBeDisabled();
  expect(saves.at(-1)?.draft).not.toHaveProperty("acknowledged");
  await user.click(acknowledgement);
  await user.click(button("Finish setup"));
  expect(await screen.findByText(/Could not finish setup/)).toBeVisible();
  expect(acknowledgement).toBeChecked();
  await user.dblClick(button("Finish setup"));
  expect(await screen.findByRole("heading", { name: "Your plan is saved" })).toBeVisible();
  expect(requests).toEqual([
    { revision: 7, acknowledged: true },
    { revision: 7, acknowledged: true },
  ]);
});

test("a review error returns to the first invalid page and focuses its field", async () => {
  server.use(
    http.get("/api/onboarding", () =>
      HttpResponse.json({
        state: "draft",
        revision: 5,
        page: "review",
        draft: {
          household: { name: "Cedar", firstMonth: "2027-03", cycleDay: "" },
          accounts: [{ ...bank, balance: "2." }],
        },
      } satisfies OnboardingState),
    ),
    http.get("/api/onboarding/review", () =>
      HttpResponse.json({
        page: "accounts",
        message: "Enter a complete amount in CAD.",
      } satisfies ReviewIssue),
    ),
  );
  renderPage("/#setup");
  const balance = await screen.findByLabelText(/Opening balance/);
  await waitFor(() => expect(balance).toHaveFocus());
  expect(balance).toHaveValue("2.");
  expect(balance).toBeInvalid();
  expect(screen.queryByRole("button", { name: "Finish setup" })).not.toBeInTheDocument();
});
