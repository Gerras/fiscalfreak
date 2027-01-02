import { screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test, vi } from "vitest";
import { Overview } from "../src/pages/Reports";
import { ReviewQueue } from "../src/pages/ReviewQueue";
import { dashboard, review } from "./fixtures";
import { renderPage } from "./render";
import { server } from "./server";

const items = Array.from({ length: 26 }, (_, i) => ({
  ...review.items[0],
  id: String(i),
  description: `Invoice ${i + 1}`,
  amount: i + 1,
}));
const button = (name: string | RegExp) => screen.getByRole("button", { name });

/** Serve the requested slice and capture the public HTTP contract. */
async function openQueue(path = "/#review") {
  const requests: URLSearchParams[] = [];
  server.use(
    http.get("/api/review", ({ request }) => {
      const params = new URL(request.url).searchParams;
      requests.push(params);
      const size = Number(params.get("page_size"));
      const pages = Math.ceil(items.length / size);
      const page = Math.min(Number(params.get("page")), pages);
      const rows = params.get("sort_by") === "amount" ? items.slice().reverse() : items;
      return HttpResponse.json({
        attention_count: items.length,
        pending_count: 0,
        total_count: items.length,
        total_pages: pages,
        page,
        page_size: size,
        items: rows.slice((page - 1) * size, page * size),
      });
    }),
  );
  const { user } = renderPage(path, <ReviewQueue active />);
  await screen.findByText(/of 26$/);
  return { user, requests };
}

test("paging requests another slice, then sorting restarts at page one", async () => {
  const { user, requests } = await openQueue();
  await user.click(button("Next page"));
  expect(await screen.findByText("26–26 of 26")).toBeVisible();
  expect(screen.queryByText("Invoice 1")).toBeNull();
  expect(requests.at(-1)?.get("page")).toBe("2");
  await user.click(button("Amount"));
  await screen.findByText("1–25 of 26");
  expect(Object.fromEntries(requests.at(-1) ?? [])).toMatchObject({
    page: "1",
    sort_by: "amount",
    sort_direction: "desc",
  });
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("Invoice 26");
  expect(location.search).toBe("?t.review.sort=-amount");
});

test("a stale bookmarked page is corrected to the last page returned by the API", async () => {
  const { requests } = await openQueue("/?t.review.page=50#review");
  expect(requests[0].get("page")).toBe("50");
  await waitFor(() => expect(location.search).toBe("?t.review.page=2"));
  expect(await screen.findByText("Invoice 26")).toBeVisible();
  expect(button("Next page")).toBeDisabled();
});

test("a new page size is sent to the server and saved for this table", async () => {
  const { user, requests } = await openQueue();
  await user.selectOptions(screen.getByLabelText("Needs attention rows per page"), "10");
  await screen.findByText("1–10 of 26");
  expect(requests.at(-1)?.get("page_size")).toBe("10");
  expect(localStorage.getItem("fiscalfreak.table.review.size")).toBe("10");
  expect(screen.getAllByRole("row")).toHaveLength(11);
});

test("print loads every matching row and restores the user’s page afterwards", async () => {
  const { user } = await openQueue("/?t.review.page=2#review");
  let visibleRows = 0;
  const printed = vi.spyOn(window, "print").mockImplementation(() => {
    visibleRows = screen.getAllByRole("row").length;
  });
  await user.click(button("Print all rows"));
  await waitFor(() => expect(printed).toHaveBeenCalledOnce());
  expect(visibleRows).toBe(27);
  await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(2));
  expect(location.search).toBe("?t.review.page=2");
});

test("a changed result count prevents printing a mixed set", async () => {
  const { user } = await openQueue();
  const printed = vi.spyOn(window, "print").mockImplementation(() => {});
  server.use(http.get("/api/review", () => HttpResponse.json(review)));
  await user.click(button("Print all rows"));
  expect(await screen.findByRole("button", { name: /Print failed/ })).toBeEnabled();
  expect(printed).not.toHaveBeenCalled();
});

test("hidden sort can be reset and a required column cannot be hidden by stale preferences", async () => {
  localStorage.setItem("fiscalfreak.table.review.hidden", JSON.stringify(["date", "amount"]));
  const { user } = await openQueue("/?t.review.sort=-amount#review");
  expect(button("Date")).toBeVisible();
  expect(screen.queryByRole("columnheader", { name: "Amount" })).toBeNull();
  await user.click(button(/Reset sort/));
  await waitFor(() => expect(location.search).toBe(""));
  expect(await screen.findByText("Invoice 1")).toBeVisible();
});

test("local period sorting changes the row order and preserves unrelated options", async () => {
  const { user } = renderPage(
    "/?mode=compact#overview",
    <Overview data={dashboard} active={false} openSpending={vi.fn()} />,
  );
  const rows = () =>
    within(screen.getByRole("table", { name: "Monthly spending" })).getAllByRole("row");
  await user.click(button("Period"));
  await user.click(button("Period"));
  expect(rows()[1]).toHaveTextContent("2026-01");
  expect(location.search).toBe("?mode=compact&t.overview.sort=-period");
});
