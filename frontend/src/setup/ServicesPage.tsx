import type { AccountDraft, BillDraft, ServiceDraft } from "../api/generated";
import { Button } from "../components/ui";
import { cadToCents, rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { money } from "../utils";
import { AccountOptions, CostFields, emptyCost } from "./CostFields";
import { PlanRows } from "./PlanRows";
import type { PlanSection } from "./planDraft";
import { canLinkBill } from "./planValues";

/** Start with an unassigned service and no duplicate cost. */
function newService(): ServiceDraft {
  return { ...emptyCost, id: crypto.randomUUID(), name: "", paymentId: "", billId: "" };
}

/** Reuse an existing bill's details or capture a standalone service. */
export const ServicesPage = withFieldGroup({
  defaultValues: { answer: "", rows: [] } as PlanSection<ServiceDraft>,
  props: { accounts: [] as AccountDraft[], bills: [] as BillDraft[], firstMonth: "" },
  render: ({ group, accounts, bills, firstMonth }) => (
    <group.Field name="rows" mode="array">
      {(rows) => (
        <group.Subscribe selector={(state) => state.values}>
          {(section) => (
            <div className="space-y-4">
              <p className="text-sm text-muted">
                If you already entered Internet under Bills, choose that bill here to count it once.
                For a new expense, such as a streaming subscription, enter its own payment details.
                {bills.some((bill) => bill.cardIds.length === 0 && !canLinkBill(bill)) &&
                  " Bills with multiple payments a month are already included. Leave them off this page."}
              </p>
              <PlanRows
                section={section}
                label="Service"
                noneLabel="No recurring services"
                add={() => rows.pushValue(newService())}
                remove={(index) => void rows.removeValue(index)}
                moveUp={(index) => rows.swapValues(index - 1, index)}
                changeAnswer={(value) => group.setFieldValue("answer", value)}
              >
                {(service, index) => {
                  const row = `rows[${index}]` as const;
                  const available = bills.filter(
                    (bill) =>
                      canLinkBill(bill) &&
                      !section.rows.some(
                        (item) => item.id !== service.id && item.billId === bill.id,
                      ),
                  );
                  const linked = available.find((bill) => bill.id === service.billId);
                  const card = accounts.some(
                    (a) => a.id === service.paymentId && a.kind === "card",
                  );
                  return (
                    <div className="grid items-start gap-3 sm:grid-cols-2">
                      <group.AppField
                        name={`${row}.name`}
                        validators={rowValidators(({ value }) =>
                          value.trim() ? undefined : "Enter a service name.",
                        )}
                      >
                        {(field) => <field.TextField label="Service name" maxLength={120} />}
                      </group.AppField>
                      <group.AppField
                        name={`${row}.billId`}
                        validators={rowValidators(({ value }) =>
                          !value || available.some((bill) => bill.id === value)
                            ? undefined
                            : "Choose a bill or enter a new expense.",
                        )}
                        listeners={{
                          onChange: ({ value }) => {
                            group.setFieldValue(row, {
                              ...group.getFieldValue(row),
                              ...emptyCost,
                              paymentId: "",
                              billId: value,
                            });
                          },
                        }}
                      >
                        {(field) => (
                          <field.SelectField label="Already entered under Bills?">
                            <option value="">No, enter a new expense</option>
                            {service.billId && !linked && (
                              <option value={service.billId} disabled>
                                Bill unavailable
                              </option>
                            )}
                            {available.map((bill) => (
                              <option key={bill.id} value={bill.id}>
                                {bill.name}
                              </option>
                            ))}
                          </field.SelectField>
                        )}
                      </group.AppField>
                      {linked && (
                        <p className="text-sm text-muted sm:col-span-2">
                          Using {linked.name} · {money(cadToCents(linked.amount))} ·{" "}
                          {linked.frequency} ·{" "}
                          {accounts.find((a) => a.id === linked.fundingId)?.name}. This adds no
                          second payment.
                        </p>
                      )}
                      {!service.billId && (
                        <>
                          <group.AppField
                            name={`${row}.paymentId`}
                            validators={rowValidators(({ value }) =>
                              accounts.some((a) => a.id === value)
                                ? undefined
                                : "Choose a payment account.",
                            )}
                            listeners={{
                              onChange: () => {
                                group.setFieldValue(`${row}.due`, "");
                                group.setFieldValue(`${row}.remaining`, "");
                              },
                            }}
                          >
                            {(field) => (
                              <field.SelectField label="Payment account">
                                <AccountOptions accounts={accounts} selected={field.state.value} />
                              </field.SelectField>
                            )}
                          </group.AppField>
                          {card && (
                            <p className="text-sm text-muted sm:col-span-2">
                              This charge counts in your forecast. The card statement covers the
                              payment from your bank account.
                            </p>
                          )}
                          {card && (service.due || service.remaining) && (
                            <div className="sm:col-span-2">
                              <p className="text-sm text-muted">
                                This account is now a card. Clear the previous cash payment details.
                              </p>
                              <Button
                                onClick={() => {
                                  group.setFieldValue(`${row}.due`, "");
                                  group.setFieldValue(`${row}.remaining`, "");
                                }}
                              >
                                Clear cash payment details
                              </Button>
                            </div>
                          )}
                          <CostFields
                            key={`${row}-${service.paymentId}`}
                            bill={undefined}
                            statement={false}
                            awaiting={false}
                            form={group}
                            fields={row}
                            firstMonth={firstMonth}
                            card={card}
                          />
                        </>
                      )}
                    </div>
                  );
                }}
              </PlanRows>
            </div>
          )}
        </group.Subscribe>
      )}
    </group.Field>
  ),
});
