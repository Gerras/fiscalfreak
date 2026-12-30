import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import * as PlanDriver from "./planDriver";
import { createBillDraft, createBillsSectionDraft, createIncomeSectionDraft } from "./planFixtures";

/** Resume an $80 bill with the requested amount outstanding. */
function openBill(remaining: string) {
  return PlanDriver.open("bills", {
    income: createIncomeSectionDraft(),
    bills: createBillsSectionDraft({ rows: [createBillDraft({ remaining })] }),
  });
}

test("a bill with no payment answer cannot silently count as paid", async () => {
  const { user, saves } = await openBill("");
  await user.click(PlanDriver.button("Continue"));
  expect(screen.getByRole("radio", { name: "Unpaid" })).toHaveFocus();
  expect(saves).toHaveLength(0);
});

test("unpaid follows an edited bill total", async () => {
  const { user, saves } = await openBill("80.00");
  const total = screen.getByLabelText(/Full amount/);
  await user.clear(total);
  await user.type(total, "95");
  expect(screen.getByRole("radio", { name: "Unpaid" })).toBeChecked();
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Recurring expenses" })).toBeVisible();
  expect(saves.at(-1)?.draft.bills?.rows?.[0].remaining).toBe("95");
});

test("resuming a partial payment keeps the unpaid amount editable", async () => {
  const { user, saveAndResume } = await openBill("50");
  expect(screen.getByRole("radio", { name: "Partly paid" })).toBeChecked();
  expect(screen.getByLabelText(/Still to pay/)).toHaveValue("50.00");
  await user.click(screen.getByRole("radio", { name: "Paid" }));
  await saveAndResume();
  expect(screen.getByRole("radio", { name: "Paid" })).toBeChecked();
  expect(screen.queryByLabelText(/Still to pay/)).not.toBeInTheDocument();
});
