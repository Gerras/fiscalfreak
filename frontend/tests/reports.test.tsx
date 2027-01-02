import { screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test } from "vitest";
import { Recurring } from "../src/pages/Recurring";
import { Review } from "../src/pages/Review";
import { dashboard, review } from "./fixtures";
import { renderPage } from "./render";
import { server } from "./server";
import { createSettingsPlan, installSettings } from "./settingsFixtures";

/** Exercise the status picker with the same props as the active budget tab. */
async function budget(path = "/#budget") {
  const { user } = renderPage(path, <Recurring forecast={dashboard.forecast} active />);
  const status = await screen.findByRole("combobox", { name: "Status" });
  return { user, status };
}

test("filtering services updates both the bookmark and the saved preference", async () => {
  const { user, status } = await budget();
  await user.selectOptions(status, "active");
  expect(screen.getByText("Cloud Radio")).toBeVisible();
  expect(screen.queryByText("Old Radio")).toBeNull();
  expect(location.search).toContain("status=active");
  expect(localStorage.getItem("fiscalfreak.budget.status")).toBe("active");
});

test("a budget bookmark overrides the saved filter and All statuses clears it", async () => {
  localStorage.setItem("fiscalfreak.budget.status", "active");
  const { user, status } = await budget("/?status=cancelled#budget");
  expect(status).toHaveValue("cancelled");
  expect(screen.queryByText("Cloud Radio")).toBeNull();
  await user.selectOptions(status, "");
  expect(screen.getByText("Cloud Radio")).toBeVisible();
  expect(location.search).toBe("");
  expect(localStorage.getItem("fiscalfreak.budget.status")).toBeNull();
});

test("keyboard navigation moves focus to the new tab and removes stale filters", async () => {
  installSettings(createSettingsPlan());
  const { user } = renderPage("/?status=active#budget");
  const tab = await screen.findByRole("tab", { selected: true });
  tab.focus();
  await user.keyboard("{End}");
  expect(await screen.findByRole("tab", { name: "Settings", selected: true })).toHaveFocus();
  expect(location.hash).toBe("#settings");
  expect(location.search).toBe("");
  expect(await screen.findByRole("button", { name: "Edit Household" })).toBeVisible();

  await user.keyboard("{ArrowLeft}");
  expect(await screen.findByRole("tab", { name: /Review/, selected: true })).toHaveFocus();
  expect(location.hash).toBe("#review");
  expect(location.search).toBe("");
  expect(await screen.findByText("Mystery charge")).toBeVisible();
});

test("the review queue pairs reasons with transactions and provides both CSV links", async () => {
  renderPage("/#review", <Review data={dashboard} active />);
  const row = await screen.findByRole("row", { name: /Mystery charge/ });
  expect(row).toHaveTextContent("Visa");
  expect(row).toHaveTextContent("Check category");
  expect(row).toHaveTextContent("$3.75");
  expect(screen.getByRole("link", { name: "Review CSV" })).toHaveAttribute("href", "/review.csv");
  expect(screen.getByRole("link", { name: "Full ledger CSV" })).toHaveAttribute(
    "href",
    "/ledger.csv",
  );
});

test("pending transactions have a separate count and stay out of Needs attention", async () => {
  server.use(
    http.get("/api/review", ({ request }) => {
      const pending = new URL(request.url).searchParams.get("queue") === "pending";
      return HttpResponse.json({
        ...review,
        pending_count: 1,
        items: pending
          ? [{ ...review.items[0], id: "pending", description: "Cafe", review_reason: "Pending" }]
          : review.items,
      });
    }),
  );
  const { user } = renderPage("/#review", <Review data={dashboard} active />);
  expect(await screen.findByRole("button", { name: "Needs attention (1)" })).toBePressed();
  expect(screen.queryByText("Cafe")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Pending (1)" }));
  expect(await screen.findByRole("table", { name: "Pending" })).toHaveTextContent("Cafe");
  expect(screen.queryByText("Mystery charge")).toBeNull();
});

test("coverage and excluded movements open independently from the flagged queue", async () => {
  const { user } = renderPage("/#review", <Review data={dashboard} active />);
  await user.click(screen.getByText("Coverage by account"));
  expect(
    within(screen.getByRole("table", { name: "Coverage by account" })).getByText("Wallet"),
  ).toBeVisible();
  await user.click(screen.getByText("Excluded movements"));
  expect(screen.getByText("Card payment")).toBeVisible();
});

test("retry recovers from a review request failure", async () => {
  server.use(
    http.get("/api/review", () => new HttpResponse(null, { status: 503 }), { once: true }),
  );
  const { user } = renderPage("/#review", <Review data={dashboard} active />);
  await user.click(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Mystery charge")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("an empty review result is distinguished from a failed request", async () => {
  server.use(
    http.get("/api/review", () => HttpResponse.json({ ...review, items: [], total_count: 0 })),
  );
  renderPage("/#review", <Review data={{ ...dashboard, review_count: 0 }} active />);
  expect(await screen.findByText("All caught up. No transactions need review.")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});
