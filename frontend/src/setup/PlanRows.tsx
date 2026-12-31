import type { ReactNode } from "react";
import { Button } from "../components/ui";
import type { PlanSection } from "./planDraft";

const maxRows = 100;

/** Keep each repeated row and its controls tied to its stable identity. */
export function PlanRows<T extends { id: string }>({
  section,
  label,
  noneLabel,
  add,
  remove,
  moveUp,
  changeAnswer,
  children,
  suggestions,
  canRemove,
  canMove,
}: {
  section: PlanSection<T>;
  label: string;
  noneLabel: string;
  add: () => void;
  remove: (index: number) => void;
  moveUp: (index: number) => void;
  changeAnswer: (answer: PlanSection<T>["answer"]) => void;
  children: (row: T, index: number) => ReactNode;
  suggestions?: ReactNode;
  canRemove?: (row: T) => boolean;
  canMove?: (row: T) => boolean;
}) {
  const { rows, answer } = section;
  return (
    <div className="space-y-4">
      {rows.map((row, index) => (
        <fieldset key={row.id} className="min-w-0 space-y-3 rounded-xl border border-line p-4">
          <legend className="px-1 font-semibold">
            {label} {index + 1}
          </legend>
          {children(row, index)}
          <div className="flex flex-wrap gap-2">
            {(!canMove || (index > 0 && canMove(row) && canMove(rows[index - 1]))) && (
              <Button disabled={index === 0} onClick={() => moveUp(index)}>
                Move up
              </Button>
            )}
            {(!canRemove || canRemove(row)) && (
              <Button
                onClick={() => {
                  remove(index);
                  if (rows.length === 1) {
                    changeAnswer("");
                  }
                }}
              >
                Remove
              </Button>
            )}
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={rows.length >= maxRows}
          onClick={() => {
            changeAnswer("listed");
            add();
          }}
        >
          Add {label.toLowerCase()}
        </Button>
        {rows.length < maxRows && suggestions}
        {rows.length === 0 && (
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={answer === "none"}
              onChange={(event) => changeAnswer(event.currentTarget.checked ? "none" : "")}
            />
            {noneLabel}
          </label>
        )}
      </div>
    </div>
  );
}
