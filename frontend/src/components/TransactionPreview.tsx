import { money } from "../utils";

/** The preview covers all affected transactions and the selected period's spending totals. */
export interface TransactionPreview {
  affected: number;
  outsidePeriod: number;
  protectedCount: number;
  net: { before: number; after: number };
  categories: { category: string; before: number; after: number }[];
}

/** Display the selected period's net and category changes in cents. */
export function Preview({ preview }: { preview: TransactionPreview }) {
  return (
    <section aria-label="Preview" className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
      <p className="font-medium">
        {preview.affected} affected · {preview.outsidePeriod} outside this period
      </p>
      <p className="text-muted">{preview.protectedCount} protected transactions excluded</p>
      <table className="w-full text-right tabular-nums">
        <thead>
          <tr>
            <th className="text-left">This period</th>
            <th>Before</th>
            <th>After</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className="text-left">
              Net spending
            </th>
            <td>{money(preview.net.before)}</td>
            <td>{money(preview.net.after)}</td>
          </tr>
          {preview.categories.map(({ category, before, after }) => (
            <tr key={category}>
              <th scope="row" className="py-1 text-left font-medium wrap-anywhere">
                {category}
              </th>
              <td>{money(before)}</td>
              <td>{money(after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
