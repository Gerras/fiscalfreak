import { screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test, vi } from "vitest";
import { cafe, dashboard, market, page, summary } from "./fixtures";
import { renderPage } from "./render";
import { server } from "./server";

const transactions = "/api/spending/transactions";
const summaries = "/api/spending/summary";
const button = (name: RegExp | string) => screen.getByRole("button", { name });

/** A filtered response intentionally omits incompatible merchants and day matches. */
function groceries() {
  server.use(
    http.get(summaries, ({ request }) => {
      const params = new URL(request.url).searchParams;
      if (!params.get("category") && !params.get("merchant")) {
        return HttpResponse.json(summary);
      }
      return HttpResponse.json({
        ...summary,
        merchants: { "Maple Market": 2200 },
        categories: { Groceries: 2200 },
      });
    }),
    http.get(transactions, ({ request }) => {
      const query = new URL(request.url).searchParams;
      if (query.get("day") === cafe.date) {
        return HttpResponse.json(page([cafe]));
      }
      return HttpResponse.json(
        page(query.get("category") || query.get("merchant") ? [market] : [market, cafe]),
      );
    }),
  );
}

test("partial months display the warning and both completed-month calculations", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 1, 1, 12));
  renderPage("/#spending");
  expect(await screen.findByText(/Coverage is partial or unverified/)).toBeVisible();
  expect(screen.getByText("Daily average").closest("article")).toHaveTextContent("$1.00");
  expect(screen.getByText("Change vs previous").closest("article")).toHaveTextContent("+55.0%");
});
test("the current month averages elapsed days and defers the month comparison", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 0, 4, 12));
  renderPage("/#spending");
  expect(await screen.findByText(/4 days through today/)).toBeVisible();
  expect(screen.getByText("Daily average").closest("article")).toHaveTextContent("$5.50");
  expect(screen.getByText("Change vs previous").closest("article")).toHaveTextContent(
    "Available after this month ends",
  );
});
test("category selection narrows merchants and its transaction chip clears it", async () => {
  groceries();
  const { user } = renderPage("/#spending");
  const categories = within(await screen.findByRole("region", { name: "Spending by category" }));
  await user.click(categories.getByRole("button", { name: /^Groceries/ }));
  await screen.findByText(/1 of 2 transactions/);
  await waitFor(() => expect(screen.queryByRole("button", { name: /Sunny Cafe/ })).toBeNull());
  expect(button(/Maple Market/)).toBeVisible();
  const chip = button(/Remove category filter Groceries/);
  expect(chip.closest("section")).toHaveAccessibleName("Transactions");
  await user.click(chip);
  expect(await screen.findByRole("button", { name: /Sunny Cafe/ })).toBeVisible();
  expect(location.search).not.toContain("category");
});

test("merchant selection narrows categories without putting merchant names into the URL", async () => {
  groceries();
  const { user } = renderPage("/#spending");
  const merchants = within(await screen.findByRole("region", { name: "Top merchants" }));
  await user.click(merchants.getByRole("button", { name: /Maple Market/ }));
  await waitFor(() => expect(screen.queryByRole("button", { name: /^Dining/ })).toBeNull());
  expect(button(/Remove merchant filter Maple Market/)).toBeVisible();
  expect(location.search).not.toContain("Maple");
  expect(button(/^Groceries/)).toBeVisible();
});

test("switching days drops incompatible filters and the day chip remains removable", async () => {
  groceries();
  const { user } = renderPage("/?month=2026-01&category=Groceries#spending");
  await screen.findByText(/1 of 2 transactions/);
  await user.selectOptions(screen.getByRole("combobox", { name: "day" }), cafe.date);
  expect(await screen.findByText("Tea and lunch")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Remove category/ })).toBeNull();
  await user.click(button(/Remove day filter/));
  expect(await screen.findByText("Fresh fruit")).toBeVisible();
  expect(button("Clear filters")).toBeDisabled();
});

test("search goes to the API, stays private and can be cleared from an empty table", async () => {
  server.use(
    http.get(transactions, ({ request }) =>
      HttpResponse.json(
        page(new URL(request.url).searchParams.get("search") === "absent" ? [] : [market]),
      ),
    ),
  );
  const { user } = renderPage("/#spending");
  await user.type(await screen.findByRole("searchbox"), "absent");
  expect(await screen.findByText(/Clear filters to see all transactions/)).toBeVisible();
  expect(location.search).not.toContain("absent");
  expect(JSON.stringify(localStorage)).not.toContain("absent");
  await user.click(button("Clear filters"));
  expect(await screen.findByText("Fresh fruit")).toBeVisible();
});

test("month changes reset stale dates, categories and pages while keeping the sort", async () => {
  const { user } = renderPage(
    "/?month=2026-01&day=2026-01-02&category=Groceries&t.transactions.sort=-amount#spending",
  );
  await screen.findByRole("group", { name: "Active filters" });
  await user.click(button("Previous month"));
  expect(screen.getByLabelText("Spending month")).toHaveValue("2025-12");
  const params = new URLSearchParams(location.search);
  expect(Object.fromEntries(params)).toEqual({
    month: "2025-12",
    "t.transactions.sort": "-amount",
  });
  expect(button("Previous month")).toBeDisabled();
});

test("an empty dashboard explains why there are no spending controls", async () => {
  server.use(
    http.get("/api/dashboard", () => HttpResponse.json({ ...dashboard, periods: {}, net: 0 })),
  );
  renderPage("/#spending");
  expect(await screen.findByText("No reporting periods available.")).toBeVisible();
  expect(screen.queryByLabelText("Spending month")).toBeNull();
});

test("transaction rows distinguish refunds and pending charges", async () => {
  server.use(
    http.get(transactions, () =>
      HttpResponse.json(
        page([
          { ...market, amount: -500, kind: "refund" },
          { ...cafe, status: "pending" },
        ]),
      ),
    ),
  );
  renderPage("/#spending");
  const table = within(await screen.findByRole("table", { name: "Transactions" }));
  expect(await table.findByText("Refund")).toBeVisible();
  expect(table.getByText("-$5.00")).toBeVisible();
  expect(table.getByText("pending")).toBeVisible();
});
