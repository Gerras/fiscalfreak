import type { AccountDraft, BillDraft, ServiceDraft } from "../api/generated";
import { Button } from "../components/ui";
import { rowValidators } from "../forms/drafts";
import { withFieldGroup } from "../forms/form";
import { AccountOptions, CostFields, emptyCost } from "./CostFields";
import { PlanRows } from "./PlanRows";
import type { PlanSection } from "./planDraft";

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
                Link a service to its bill to count it once. A card subscription adds a cost to your
                forecast. The card statement covers its cash payment.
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
                      bill.cardIds.length === 0 &&
                      !section.rows.some(
                        (item) => item.id !== service.id && item.billId === bill.id,
                      ),
                  );
                  const linked = available.find((bill) => bill.id === service.billId);
                  const card = accounts.some(
                    (a) => a.id === service.paymentId && a.kind === "card",
                  );
                  return (
                    <div className="grid gap-3 sm:grid-cols-2">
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
                          !value || linked
                            ? undefined
                            : "Choose an available bill or enter a separate service.",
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
                          <field.SelectField label="Link to bill">
                            <option value="">Separate service</option>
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
                          {linked.name} · {linked.amount} CAD · {linked.frequency} ·{" "}
                          {accounts.find((a) => a.id === linked.fundingId)?.name}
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
                            key={row}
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
