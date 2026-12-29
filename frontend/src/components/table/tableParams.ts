export const pageSizes = [10, 25, 50, 100] as const;
export type TableSort = { id: string; desc: boolean };

export function readTableParams(
  search: string,
  id: string,
  columns: string[],
  initial?: TableSort,
) {
  const params = new URLSearchParams(search);
  const page = Number(params.get(`t.${id}.page`));
  const raw = params.get(`t.${id}.sort`) ?? "";
  const column = raw.replace(/^-/, "");
  return {
    page: Number.isSafeInteger(page) && page > 0 && page <= 10000000 ? page : 1,
    sort: column && columns.includes(column) ? { id: column, desc: raw.startsWith("-") } : initial,
  };
}

export function clearTableParams(params: URLSearchParams) {
  for (const key of [...params.keys()]) {
    if (key.startsWith("t.")) {
      params.delete(key);
    }
  }
}
