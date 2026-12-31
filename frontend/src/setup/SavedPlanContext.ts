import { createContext } from "react";
import type { PlanDraft } from "./planDraft";

/** Use the original plan to protect saved records while editing a Settings section. */
export const SavedPlanContext = createContext<PlanDraft | null>(null);

/** A standalone service paid from cash has its own bill and payment history. */
export function hasDirectDebit(plan: PlanDraft, id: string) {
  const service = plan.services.rows.find((row) => row.id === id);
  return (
    !!service &&
    !service.billId &&
    plan.accounts.some((account) => account.id === service.paymentId && account.kind !== "card")
  );
}
