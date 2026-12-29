import { screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test } from "vitest";
import { cafe, market, page, summary } from "./fixtures";
import { renderPage } from "./render";
import { server } from "./server";

/** Hold the two independent requests until the test has inspected the visible report. */
function slowRefresh(month = "2026-01") {
  const purchase = { ...cafe, date: `${month}-05` };
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Set<string>();
  server.use(
    http.get("/api/spending/summary", async () => {
      started.add("summary");
      await ready;
      return HttpResponse.json({
        ...summary,
        period: month,
        daily: { [purchase.date]: purchase.amount },
        categories: { Dining: purchase.amount },
        merchants: { [purchase.merchant]: purchase.amount },
        largest: purchase,
        transaction_count: 1,
      });
    }),
    http.get("/api/spending/transactions", async () => {
      started.add("transactions");
      await ready;
      return HttpResponse.json(page([purchase]));
    }),
  );
  return { release, started };
}

test("returning to Spending keeps the cached report through a slow refresh", async () => {
  const { user } = renderPage("/#spending");
  await screen.findByText("Fresh fruit");
  await screen.findByText(/2 of 2 transactions/);
  const tab = screen.getByRole("tab", { selected: true });
  tab.focus();
  await user.keyboard("{Home}");
  expect(location.hash).toBe("#overview");
  const { release, started } = slowRefresh();
  const flashes: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.textContent?.includes("Loading spending")) {
          flashes.push(node.textContent);
        }
      }
    }
  });
  observer.observe(document.body, { subtree: true, childList: true });
  try {
    await user.keyboard("{ArrowRight}");
    expect(location.hash).toBe("#spending");
    await waitFor(() => expect(started.size).toBe(2));
    expect(flashes).toEqual([]);
    expect(screen.getByText("Largest purchase").closest("article")).toHaveTextContent(
      market.merchant,
    );
    expect(screen.getByText("Fresh fruit")).toBeVisible();
  } finally {
    observer.disconnect();
    release();
  }
  expect(await screen.findByText(/1 of 1 transactions/)).toBeVisible();
  expect(screen.queryByText("Fresh fruit")).toBeNull();
  expect(screen.getByText("Largest purchase").closest("article")).toHaveTextContent(cafe.merchant);
});

test("first visit shows the selected month's breakdown while both requests are pending", async () => {
  const { release, started } = slowRefresh();
  try {
    const { user } = renderPage("/");
    await user.click(await screen.findByRole("link", { name: /View spending for Jan/ }));
    const report = within(screen.getByRole("tabpanel", { name: "Spending" }));
    expect(report.queryByText(/Loading spending/)).toBeNull();
    expect(report.getByRole("button", { name: /Groceries/ })).toHaveTextContent("$22.00");
    expect(report.getByRole("button", { name: /Maple Market/ })).toBeVisible();
    await waitFor(() => expect(started.size).toBe(2));
  } finally {
    release();
  }
  expect(await screen.findByText("Tea and lunch")).toBeVisible();
});

test("a failed background refresh leaves the cached summary and rows visible", async () => {
  const { user } = renderPage("/#spending");
  await screen.findByText("Fresh fruit");
  await screen.findByText(/2 of 2 transactions/);
  screen.getByRole("tab", { selected: true }).focus();
  await user.keyboard("{Home}");
  server.use(
    http.get("/api/spending/summary", () => new HttpResponse(null, { status: 503 }), {
      once: true,
    }),
    http.get("/api/spending/transactions", () => new HttpResponse(null, { status: 503 }), {
      once: true,
    }),
  );
  await user.keyboard("{ArrowRight}");
  expect(await screen.findByText(/Unable to refresh spending/)).toBeVisible();
  expect(await screen.findByText(/Unable to refresh transactions/)).toBeVisible();
  expect(screen.getByText("Largest purchase").closest("article")).toHaveTextContent(
    market.merchant,
  );
  expect(screen.getByText("Fresh fruit")).toBeVisible();
  for (const retry of screen.getAllByRole("button", { name: "Retry" })) {
    await user.click(retry);
  }
  await waitFor(() => expect(screen.queryAllByText(/Unable to refresh/)).toHaveLength(0));
  expect(screen.getByText("Fresh fruit")).toBeVisible();
});

test("a cold bookmark keeps its day until the selected month's summary arrives", async () => {
  const { release, started } = slowRefresh();
  try {
    renderPage("/?month=2026-01&day=2026-01-05#spending");
    expect(
      await screen.findByRole("button", { name: /Remove day filter 2026-01-05/ }),
    ).toBeVisible();
    await waitFor(() => expect(started.size).toBe(2));
    expect(location.search).toContain("day=2026-01-05");
  } finally {
    release();
  }
  await screen.findByText(/1 of 1 transactions/);
  expect(screen.getByRole("combobox", { name: "day" })).toHaveValue(cafe.date);
});

test("a different month never inherits the cached month’s purchases", async () => {
  const { user } = renderPage("/#spending");
  await screen.findByText(/2 of 2 transactions/);
  const { release, started } = slowRefresh("2025-12");
  try {
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    await waitFor(() => expect(started.size).toBe(2));
    expect(screen.getByLabelText("Spending month")).toHaveValue("2025-12");
    expect(
      screen.getByText("Net spending", { selector: "article div" }).closest("article"),
    ).toHaveTextContent("$20.00");
    expect(screen.getByText("Largest purchase").closest("article")).not.toHaveTextContent(
      market.merchant,
    );
    expect(screen.queryByText("Fresh fruit")).toBeNull();
  } finally {
    release();
  }
  const table = within(screen.getByRole("table", { name: "Transactions" }));
  expect(await table.findByText("2025-12-05")).toBeVisible();
});
