import { screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test } from "vitest";
import type { ReviewIssue } from "../src/api/generated";
import { openFailedFinish, openSavings, openShortfall } from "./finishEditor";
import { installReview, nest, transfer } from "./finishFixtures";
import { button, openPlan } from "./planEditor";
import { bank, none } from "./planFixtures";
import { server } from "./server";

test("listed savings balances require confirmation", async () => {
  const { user } = await openSavings({ accounts: [bank, nest] });
  expect(screen.getByText(/Nest · \$1,200.00/)).toBeVisible();
  await user.click(button("Continue"));
  expect(screen.getByLabelText("Existing savings")).toHaveFocus();
});

test("the amount left to transfer cannot exceed the contribution", async () => {
  const { user, addContribution } = await openSavings({
    accounts: [bank, nest],
    savings: { ...none, existing: "listed", reserve: "0" },
  });
  const row = await addContribution({ ...transfer, amount: "200", remaining: "201" });
  await user.click(button("Continue"));
  expect(row.getByLabelText(/Still to transfer/)).toHaveFocus();
});

test("an unfinished cash reserve blocks review", async () => {
  const { user, saves } = await openSavings({
    savings: { ...none, existing: "none", reserve: "3." },
  });
  await user.click(button("Continue"));
  expect(screen.getByLabelText(/Cash reserve/)).toHaveFocus();
  expect(saves).toHaveLength(0);
});

test("resuming preserves an unfinished reserve and a fully transferred contribution", async () => {
  const { user, saves, addContribution, saveAndResume } = await openSavings({
    accounts: [bank, nest],
  });
  await user.selectOptions(screen.getByLabelText("Existing savings"), "listed");
  await addContribution(transfer);
  await user.type(screen.getByLabelText(/Cash reserve/), "3.");
  await saveAndResume();
  expect(screen.getByLabelText(/Cash reserve/)).toHaveValue("3.");
  expect(saves.at(-1)?.draft.savings).toMatchObject({
    existing: "listed",
    reserve: "3.",
    rows: [{ sourceId: "bank", destinationId: "nest", remaining: "0" }],
  });
});

test("confirming no savings or contributions saves the reserve for review", async () => {
  const { revisions } = installReview();
  const { user, saves } = await openSavings();
  await user.selectOptions(screen.getByLabelText("Existing savings"), "none");
  await user.click(screen.getByLabelText("No planned contributions"));
  await user.type(screen.getByLabelText(/Cash reserve/), "3500");
  await user.click(button("Continue"));
  expect(await screen.findByText("Cash shortfall of $500.00")).toBeVisible();
  expect(saves.at(-1)?.draft.savings).toEqual({
    answer: "none",
    rows: [],
    existing: "none",
    reserve: "3500",
  });
  expect(revisions).toEqual([saves[0].revision + 1]);
});

test("a cash shortfall requires acknowledgement before finishing", async () => {
  const { user, acknowledgement } = await openShortfall();
  expect(screen.getByText("Cash shortfall of $500.00")).toBeVisible();
  expect(button("Finish setup")).toBeDisabled();
  await user.click(acknowledgement);
  expect(button("Finish setup")).toBeEnabled();
});

test("editing savings requires fresh acknowledgement for the revised review", async () => {
  const { user, saves, acknowledgement, reviseReserve, revisions } = await openShortfall();
  await user.click(acknowledgement);
  const revised = await reviseReserve("3500.00");
  expect(revised).not.toBeChecked();
  expect(button("Finish setup")).toBeDisabled();
  expect(saves.at(-1)?.draft).not.toHaveProperty("acknowledged");
  expect(revisions).toHaveLength(2);
  expect(revisions[1]).toBeGreaterThan(revisions[0]);
});

test("finishing after an edit submits the latest revision", async () => {
  const { user, acknowledgement, reviseReserve, revisions, requests } = await openShortfall();
  await user.click(acknowledgement);
  const revised = await reviseReserve("3500.00");
  await user.click(revised);
  await user.click(button("Finish setup"));
  expect(await screen.findByRole("heading", { name: "Your plan is saved" })).toBeVisible();
  expect(requests).toEqual([{ revision: revisions.at(-1), acknowledged: true }]);
});

test("a failed finish retains acknowledgement and retries the same revision", async () => {
  const { user, acknowledgement, revisions, requests, error } = await openFailedFinish();
  expect(error).toBeVisible();
  expect(acknowledgement).toBeChecked();
  await user.click(button("Finish setup"));
  expect(await screen.findByRole("heading", { name: "Your plan is saved" })).toBeVisible();
  expect(requests).toEqual([
    { revision: revisions[0], acknowledged: true },
    { revision: revisions[0], acknowledged: true },
  ]);
});

test("double-clicking the retry submits only one more finish request", async () => {
  const { user, requests } = await openFailedFinish();
  await user.dblClick(button("Finish setup"));
  expect(await screen.findByRole("heading", { name: "Your plan is saved" })).toBeVisible();
  expect(requests).toHaveLength(2);
});

test("a review error returns to the first invalid page and focuses its field", async () => {
  server.use(
    http.get("/api/onboarding/review", () =>
      HttpResponse.json({
        page: "accounts",
        message: "Enter a complete amount in CAD.",
      } satisfies ReviewIssue),
    ),
  );
  await openPlan("review", { accounts: [{ ...bank, balance: "2." }] });
  const balance = await screen.findByLabelText(/Opening balance/);
  await waitFor(() => expect(balance).toHaveFocus());
  expect(balance).toHaveValue("2.");
  expect(balance).toBeInvalid();
  expect(screen.queryByRole("button", { name: "Finish setup" })).not.toBeInTheDocument();
});
