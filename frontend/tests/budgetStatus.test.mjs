import assert from "node:assert/strict";
import test from "node:test";
import { restoreFilter, saveFilters, spendingLink } from "../src/pages/urlFilters.ts";

const restoreBudgetStatus = (statuses) => restoreFilter("status", statuses);
const saveBudgetStatus = (status) => saveFilters({ status });

const statuses = ["active", "cancelled"];
const key = "fiscalfreak.budget.status";

function browser(t, query = "") {
  const location = { href: "https://example.test/?view=compact" + query + "#budget" };
  const localStorage = new Map();
  const history = {
    state: { page: 1 },
    replaceState(state, _, url) {
      this.state = state;
      location.href = url.href;
    },
    pushState(state, _, url) {
      this.state = state;
      location.href = url.href;
    },
  };
  globalThis.window = {
    location,
    history,
    localStorage: {
      getItem: (name) => localStorage.get(name),
      setItem: (name, value) => localStorage.set(name, value),
      removeItem: (name) => localStorage.delete(name),
    },
  };
  t.after(() => {
    delete globalThis.window;
  });
  return { location, history, localStorage };
}

test("the URL overrides the saved status and updates the preference", (t) => {
  const { localStorage } = browser(t, "&status=active");
  localStorage.set(key, "cancelled");
  assert.equal(restoreBudgetStatus(statuses), "active");
  assert.equal(localStorage.get(key), "active");
});

test("returning to the budget restores the status and All statuses clears it", (t) => {
  const { location, history, localStorage } = browser(t);
  const initial = location.href;
  saveBudgetStatus("active");
  assert.equal(location.href, "https://example.test/?view=compact&status=active#budget");
  location.href = initial;
  assert.equal(restoreBudgetStatus(statuses), "active");
  assert.equal(location.href, "https://example.test/?view=compact&status=active#budget");
  saveBudgetStatus("");
  assert.equal(location.href, initial);
  assert.deepEqual(history.state, { page: 1 });
  assert.equal(localStorage.has(key), false);
  assert.equal(restoreBudgetStatus(statuses), "");
});

test("unsupported statuses fall back to a valid preference or All statuses", (t) => {
  const { location, localStorage } = browser(t, "&status=unknown");
  localStorage.set(key, "cancelled");
  assert.equal(restoreBudgetStatus(statuses), "cancelled");
  assert.equal(location.href, "https://example.test/?view=compact&status=cancelled#budget");
  assert.equal(restoreBudgetStatus(["active"]), "");
  assert.equal(location.href, "https://example.test/?view=compact#budget");
  assert.equal(localStorage.has(key), false);
});

test("the URL still works if the browser blocks storage", (t) => {
  const { location } = browser(t);
  Object.defineProperty(window, "localStorage", {
    get() {
      throw new Error("Storage blocked");
    },
  });
  assert.equal(restoreBudgetStatus(statuses), "");
  saveBudgetStatus("active");
  assert.equal(location.href, "https://example.test/?view=compact&status=active#budget");
  assert.equal(restoreBudgetStatus(statuses), "active");
});

test("a spending link resets period filters and preserves unrelated parameters", (t) => {
  const { location } = browser(
    t,
    "&month=2025-12&day=2025-12-21&category=Dining&status=active&t.overview.page=2",
  );
  assert.equal(spendingLink("2026-01"), "?view=compact&month=2026-01#spending");
  assert.match(location.href, /#budget$/);
});

test("Spending restores a valid saved month or falls back to the latest period", (t) => {
  const months = ["2025-12", "2026-01"];
  const { location, localStorage } = browser(t);
  const savedMonth = "fiscalfreak.spending.month";
  location.href = "https://example.test/#spending";
  localStorage.set(savedMonth, "2025-12");
  assert.equal(restoreFilter("month", months, months.at(-1)), "2025-12");
  location.href = "https://example.test/?month=invalid&day=2025-12-25&category=Dining#spending";
  localStorage.set(savedMonth, "2021-04");
  assert.equal(restoreFilter("month", months, months.at(-1)), "2026-01");
  assert.equal(location.href, "https://example.test/?month=2026-01#spending");
  assert.equal(localStorage.get(savedMonth), "2026-01");
});

test("a valid spending URL restores the month and keeps public filters out of local storage", (t) => {
  const { location, localStorage, history } = browser(t);
  location.href = "https://example.test/?month=2025-12&day=2025-12-21&category=Dining#spending";
  const months = ["2025-12", "2026-01"];
  assert.equal(restoreFilter("month", months, months.at(-1)), "2025-12");
  assert.equal(
    location.href,
    "https://example.test/?month=2025-12&day=2025-12-21&category=Dining#spending",
  );
  saveFilters({ month: "2026-01", day: "", category: "" }, true);
  assert.equal(history.state, null);
  assert.equal(location.href, "https://example.test/?month=2026-01#spending");
  saveFilters({ category: "Groceries" });
  assert.deepEqual([...localStorage], [["fiscalfreak.spending.month", "2026-01"]]);
});

test("choosing another month resets the transaction page and retains its sort", (t) => {
  const { location } = browser(t);
  location.href =
    "https://example.test/?month=2026-01&t.transactions.page=4&t.transactions.sort=-amount#spending";
  saveFilters({ month: "2026-02" }, true);
  assert.equal(
    location.href,
    "https://example.test/?month=2026-02&t.transactions.sort=-amount#spending",
  );
});
