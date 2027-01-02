import { useId } from "react";
import { inputClass } from "./ui";

/** Search existing categories or enter a new name in the same field. */
export function CategoryInput({
  options,
  value,
  onChange,
}: {
  options: Map<string, string>;
  value: string;
  onChange: (value: string) => void;
}) {
  const listId = useId();
  return (
    <label className="grid gap-1 text-sm font-medium">
      Category
      <input
        className={inputClass}
        list={listId}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        placeholder="Search or enter a new category"
      />
      <datalist id={listId}>
        {Array.from(options.values(), (category) => (
          <option key={category} value={category} />
        ))}
      </datalist>
    </label>
  );
}
