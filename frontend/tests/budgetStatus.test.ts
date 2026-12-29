import { assert, test, vi } from "vitest";
import { restoreFilter, saveFilters, spendingLink } from "../src/pages/urlFilters.ts";

const restoreBudgetStatus = (statuses: string[]) => restoreFilter("status", statuses);
const saveBudgetStatus = (status: string) => saveFilters({ status });

const statuses = ["active", "cancelled"];
const key = "fiscalfreak.budget.status";

/** Preserve unrelated history and URL state when checking filter changes. */
function browser(query = "") {
  history.replaceState({ page: 1 }, "", `/?view=compact${query}#budget`);
}

test("the URL overrides the saved status and updates the preference", () => {
  browser("&status=active");
  localStorage.setItem(key, "cancelled");
  assert.equal(restoreBudgetStatus(statuses), "active");
  assert.equal(localStorage.getItem(key), "active");
});

test("returning to the budget restores the status and All statuses clears it", () => {
  browser();
  const initial = location.href;
  saveBudgetStatus("active");
  assert.equal(location.href, "http://fiscalfreak.test/?view=compact&status=active#budget");
  history.replaceState(history.state, "", initial);
  assert.equal(restoreBudgetStatus(statuses), "active");
  assert.equal(location.href, "http://fiscalfreak.test/?view=compact&status=active#budget");
  saveBudgetStatus("");
  assert.equal(location.href, initial);
  assert.deepEqual(history.state, { page: 1 });
  assert.equal(localStorage.getItem(key), null);
  assert.equal(restoreBudgetStatus(statuses), "");
});

test("unsupported statuses fall back to a valid preference or All statuses", () => {
  browser("&status=unknown");
  localStorage.setItem(key, "cancelled");
  assert.equal(restoreBudgetStatus(statuses), "cancelled");
  assert.equal(location.href, "http://fiscalfreak.test/?view=compact&status=cancelled#budget");
  assert.equal(restoreBudgetStatus(["active"]), "");
  assert.equal(location.href, "http://fiscalfreak.test/?view=compact#budget");
  assert.equal(localStorage.getItem(key), null);
});

test("the URL still works if the browser blocks storage", () => {
  browser();
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new Error("Storage blocked");
  });
  assert.equal(restoreBudgetStatus(statuses), "");
  saveBudgetStatus("active");
  assert.equal(location.href, "http://fiscalfreak.test/?view=compact&status=active#budget");
  assert.equal(restoreBudgetStatus(statuses), "active");
});

test("a spending link resets period filters and preserves unrelated parameters", () => {
  browser("&month=2025-12&day=2025-12-21&category=Dining&status=active&t.overview.page=2");
  assert.equal(spendingLink("2026-01"), "?view=compact&month=2026-01#spending");
  assert.match(location.href, /#budget$/);
});

test("Spending restores a valid saved month or falls back to the latest period", () => {
  const months = ["2025-12", "2026-01"];
  browser();
  const savedMonth = "fiscalfreak.spending.month";
  history.replaceState(history.state, "", "http://fiscalfreak.test/#spending");
  localStorage.setItem(savedMonth, "2025-12");
  assert.equal(restoreFilter("month", months, months.at(-1)), "2025-12");
  history.replaceState(
    history.state,
    "",
    "http://fiscalfreak.test/?month=invalid&day=2025-12-25&category=Dining#spending",
  );
  localStorage.setItem(savedMonth, "2021-04");
  assert.equal(restoreFilter("month", months, months.at(-1)), "2026-01");
  assert.equal(location.href, "http://fiscalfreak.test/?month=2026-01#spending");
  assert.equal(localStorage.getItem(savedMonth), "2026-01");
});

test("a valid spending URL restores the month and keeps public filters out of local storage", () => {
  browser();
  history.replaceState(
    history.state,
    "",
    "http://fiscalfreak.test/?month=2025-12&day=2025-12-21&category=Dining#spending",
  );
  const months = ["2025-12", "2026-01"];
  assert.equal(restoreFilter("month", months, months.at(-1)), "2025-12");
  assert.equal(
    location.href,
    "http://fiscalfreak.test/?month=2025-12&day=2025-12-21&category=Dining#spending",
  );
  saveFilters({ month: "2026-01", day: "", category: "" }, true);
  assert.equal(history.state, null);
  assert.equal(location.href, "http://fiscalfreak.test/?month=2026-01#spending");
  saveFilters({ category: "Groceries" });
  assert.deepEqual(Object.entries(localStorage), [["fiscalfreak.spending.month", "2026-01"]]);
});

test("choosing another month resets the transaction page and retains its sort", () => {
  browser();
  history.replaceState(
    history.state,
    "",
    "http://fiscalfreak.test/?month=2026-01&t.transactions.page=4&t.transactions.sort=-amount#spending",
  );
  saveFilters({ month: "2026-02" }, true);
  assert.equal(
    location.href,
    "http://fiscalfreak.test/?month=2026-02&t.transactions.sort=-amount#spending",
  );
});
