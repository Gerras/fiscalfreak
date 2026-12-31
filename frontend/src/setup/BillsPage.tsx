import { useContext } from "react";
import type { AccountDraft, BillDraft } from "../api/generated";
import { Button } from "../components/ui";
import { rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { AccountOptions, CostFields, emptyCost } from "./CostFields";
import { PlanRows } from "./PlanRows";
import type { PlanSection } from "./planDraft";
import { SavedPlanContext } from "./SavedPlanContext";

/** Start a bill or suggest a single statement for a known card. */
function newBill(card?: AccountDraft): BillDraft {
  return {
    ...emptyCost,
    id: crypto.randomUUID(),
    name: card ? `${card.name} statement`.slice(0, 120) : "",
    fundingId: "",
    cardIds: card ? [card.id] : [],
    awaitingStatement: false,
  };
}

/** Let a household attach several cards to one payment without duplicating the balance. */
const StatementCards = withFieldGroup({
  defaultValues: { cardIds: [] as string[] },
  props: { cards: [] as AccountDraft[] },
  render: ({ group, cards }) => (
    <group.Field name="cardIds">
      {(field) => (
        <fieldset className="flex flex-wrap gap-3 sm:col-span-2">
          <legend className="mb-1 text-sm font-medium">Cards on this statement</legend>
          {field.state.value
            .filter((id) => !cards.some((card) => card.id === id))
            .map((id) => (
              <label key={id} className="flex items-center gap-2 text-sm text-red-700">
                <input
                  type="checkbox"
                  checked
                  disabled={field.state.value.length === 1}
                  onChange={() =>
                    field.handleChange(field.state.value.filter((item) => item !== id))
                  }
                />
                Card unavailable
              </label>
            ))}
          {cards.map((card) => {
            const ids = field.state.value;
            const included = ids.includes(card.id);
            return (
              <label key={card.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={included}
                  disabled={included && ids.length === 1}
                  onChange={() =>
                    field.handleChange(
                      included ? ids.filter((id) => id !== card.id) : [...ids, card.id],
                    )
                  }
                />
                {card.name}
              </label>
            );
          })}
        </fieldset>
      )}
    </group.Field>
  ),
});

/** Enter each bill once and keep unknown statement amounts distinct from zero. */
export const BillsPage = withFieldGroup({
  defaultValues: { answer: "", rows: [] } as PlanSection<BillDraft>,
  props: { accounts: [] as AccountDraft[], firstMonth: "" },
  /** Keep saved bills in their original positions for Monthly history. */
  render: function BillsForm({ group, accounts, firstMonth }) {
    const saved = useContext(SavedPlanContext);
    /** Only unsaved bills can be removed or moved past another new bill. */
    const isNew = (bill: BillDraft) => !saved?.bills.rows.some((row) => row.id === bill.id);
    const funding = accounts.filter((account) => account.kind !== "card");
    const cards = accounts.filter((account) => account.kind === "card");
    return (
      <group.Field name="rows" mode="array">
        {(rows) => (
          <group.Subscribe selector={(state) => state.values}>
            {(section) => {
              const available = saved
                ? []
                : cards.filter(
                    (card) => !section.rows.some((bill) => bill.cardIds.includes(card.id)),
                  );
              return (
                <div className="space-y-4">
                  <p className="text-sm text-muted">
                    Enter the full bill. Your payment status tells us how much to set aside. No
                    money moves here. For a shared statement, select all the cards it covers.
                  </p>
                  <p className="text-sm text-muted">
                    For a mortgage, choose Every two weeks for alternating weeks or Twice monthly
                    for two fixed dates.
                  </p>
                  {saved && saved.bills.rows.length > 0 && (
                    <p className="text-sm text-muted">
                      New bills follow saved bills to preserve payment history.
                    </p>
                  )}
                  <PlanRows
                    section={section}
                    label="Bill"
                    noneLabel="No bills"
                    add={() => rows.pushValue(newBill())}
                    remove={(index) => void rows.removeValue(index)}
                    moveUp={(index) => rows.swapValues(index - 1, index)}
                    canRemove={saved ? isNew : undefined}
                    canMove={saved ? isNew : undefined}
                    changeAnswer={(value) => group.setFieldValue("answer", value)}
                    suggestions={available.map((card) => (
                      <Button
                        key={card.id}
                        onClick={() => {
                          group.setFieldValue("answer", "listed");
                          rows.pushValue(newBill(card));
                        }}
                      >
                        Add statement for {card.name}
                      </Button>
                    ))}
                  >
                    {(bill, index) => {
                      const row = `rows[${index}]` as const;
                      const statement = bill.cardIds.length > 0;
                      return (
                        <div className="grid items-start gap-3 sm:grid-cols-2">
                          <group.AppField
                            name={`${row}.name`}
                            validators={rowValidators(({ value }) =>
                              value.trim() ? undefined : "Enter a bill name.",
                            )}
                          >
                            {(field) => <field.TextField label="Bill name" maxLength={120} />}
                          </group.AppField>
                          <group.AppField
                            name={`${row}.fundingId`}
                            validators={rowValidators(({ value }) =>
                              funding.some((a) => a.id === value)
                                ? undefined
                                : "Choose a funding account.",
                            )}
                          >
                            {(field) => (
                              <field.SelectField label="Funding account">
                                <AccountOptions accounts={funding} selected={field.state.value} />
                              </field.SelectField>
                            )}
                          </group.AppField>
                          {statement && (
                            <>
                              <StatementCards
                                key={row}
                                form={group}
                                fields={row}
                                cards={cards.filter(
                                  (card) =>
                                    bill.cardIds.includes(card.id) || available.includes(card),
                                )}
                              />
                              <div className="sm:col-span-2">
                                <group.AppField
                                  name={`${row}.awaitingStatement`}
                                  listeners={{
                                    onChange: ({ value }) => {
                                      if (value) {
                                        group.setFieldValue(`${row}.amount`, "");
                                        group.setFieldValue(`${row}.remaining`, "");
                                      }
                                    },
                                  }}
                                >
                                  {(field) => <field.CheckboxField label="Awaiting statement" />}
                                </group.AppField>
                              </div>
                            </>
                          )}
                          <CostFields
                            key={row}
                            bill={bill}
                            card={false}
                            form={group}
                            fields={row}
                            firstMonth={firstMonth}
                            statement={statement}
                            awaiting={bill.awaitingStatement}
                          />
                        </div>
                      );
                    }}
                  </PlanRows>
                </div>
              );
            }}
          </group.Subscribe>
        )}
      </group.Field>
    );
  },
});
