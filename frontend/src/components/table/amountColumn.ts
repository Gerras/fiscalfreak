import { money } from "../../utils";
import type { TableColumn } from "./DataTable";

export function amountColumn<T>(
  id: string,
  header: string,
  value: (row: T) => number | null | undefined,
): TableColumn<T> {
  return { id, header, numeric: true, value, cell: (row) => money(value(row)) };
}
