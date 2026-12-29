import { clearTableParams } from "../components/table/tableParams.ts";

const storageKeys = { status: "fiscalfreak.budget.status", month: "fiscalfreak.spending.month" };
export type Preference = keyof typeof storageKeys;
type Filters = Partial<Record<Preference | "day" | "category", string>>;

export function restoreFilter(key: Preference, choices: string[], fallback = "") {
  const url = new URL(window.location.href);
  let value = url.searchParams.get(key) ?? "";
  if (!choices.includes(value)) {
    try {
      value = window.localStorage.getItem(storageKeys[key]) ?? "";
    } catch {
      value = "";
    }
  }
  if (!choices.includes(value)) {
    value = fallback;
  }
  const reset = key === "month" && value !== url.searchParams.get(key);
  saveFilters(reset ? { month: value, day: "", category: "" } : { [key]: value });
  return value;
}

export function saveFilters(filters: Filters, push = false) {
  const url = new URL(window.location.href);
  if (filters.month !== undefined && filters.month !== url.searchParams.get("month")) {
    url.searchParams.delete("t.transactions.page");
  }
  for (const [key, value] of Object.entries(filters)) {
    if (value) {
      url.searchParams.set(key, value);
    } else {
      url.searchParams.delete(key);
    }
  }
  if (url.href !== window.location.href) {
    if (push) {
      window.history.pushState(null, "", url);
    } else {
      window.history.replaceState(window.history.state, "", url);
    }
  }
  for (const key of ["status", "month"] as const) {
    if (filters[key] === undefined) {
      continue;
    }
    try {
      if (filters[key]) {
        window.localStorage.setItem(storageKeys[key], filters[key]);
      } else {
        window.localStorage.removeItem(storageKeys[key]);
      }
    } catch {
      // The URL still works when browser storage is blocked.
    }
  }
}

export function spendingLink(month: string) {
  const url = new URL(window.location.href);
  for (const key of ["day", "category", "status"]) {
    url.searchParams.delete(key);
  }
  clearTableParams(url.searchParams);
  url.searchParams.set("month", month);
  return `${url.search}#spending`;
}
