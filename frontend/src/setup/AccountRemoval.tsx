import { useContext } from "react";
import { Button } from "../components/ui";
import type { PlanDraft } from "./planDraft";
import { SavedPlanContext } from "./SavedPlanContext";

/** Identify the sections that still reference an account before it can be archived. */
function accountLinks(plan: PlanDraft, id: string) {
  const links: string[] = [];
  if (plan.income.rows.some((row) => row.accountId === id)) {
    links.push("Income");
  }
  if (plan.bills.rows.some((row) => row.fundingId === id || row.cardIds.includes(id))) {
    links.push("Bills");
  }
  if (plan.services.rows.some((row) => row.paymentId === id)) {
    links.push("Recurring expenses");
  }
  if (plan.savings.rows.some((row) => row.sourceId === id || row.destinationId === id)) {
    links.push("Savings and reserve");
  }
  return links.join(", ");
}

/** Archive saved accounts only after their income, payment and savings links are clear. */
export function AccountRemoval({ id, remove }: { id: string; remove: () => void }) {
  const saved = useContext(SavedPlanContext);
  const original = saved?.accounts.find((account) => account.id === id);
  if (!saved || !original) {
    return <Button onClick={remove}>Remove</Button>;
  }
  const links = accountLinks(saved, id);
  const hint = links
    ? `Change the links in ${links} before archiving this account.`
    : "Archiving removes this account from the plan and keeps its history.";
  return (
    <>
      <Button disabled={!!links} onClick={remove}>
        Archive
      </Button>
      <p className="self-center text-sm text-muted">
        {original.kind === "card"
          ? "This card has a saved statement in Bills. Keep the card to preserve its statement."
          : hint}
      </p>
    </>
  );
}
