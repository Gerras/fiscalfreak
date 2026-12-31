import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test, vi } from "vitest";
import { dashboard } from "./fixtures";
import { createOnboardingState, installDraft } from "./planFixtures";
import { renderPage } from "./render";
import { server } from "./server";

/** Observe dashboard access while the onboarding response controls the initial route. */
function watchDashboard() {
  const load = vi.fn(() => HttpResponse.json(dashboard));
  server.use(http.get("/api/dashboard", load));
  return load;
}

test("a direct dashboard link starts a pristine household at welcome", async () => {
  const load = watchDashboard();
  const pristine = createOnboardingState({
    state: "pristine",
    revision: 0,
    page: "household",
    draft: null,
  });
  server.use(http.get("/api/onboarding", () => HttpResponse.json(pristine)));
  renderPage("/#monthly");
  expect(await screen.findByRole("heading", { name: "Welcome to FiscalFreak" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Set up my household" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Dashboard" })).not.toBeInTheDocument();
  expect(load).not.toHaveBeenCalled();
});

test("exiting the demo returns to pristine welcome without loading household reports", async () => {
  const load = watchDashboard();
  const pristine = createOnboardingState({
    state: "pristine",
    revision: 0,
    page: "household",
    draft: null,
  });
  server.use(
    http.get("/api/onboarding", () => HttpResponse.json(pristine)),
    http.get("/api/demo/dashboard", () => HttpResponse.json({ ...dashboard, transactions: [] })),
  );
  const { user } = renderPage("/#setup");
  await user.click(await screen.findByRole("button", { name: "Explore demo" }));
  expect(await screen.findByRole("heading", { name: "Monthly spending" })).toBeVisible();
  expect(screen.queryByRole("tab", { name: "Settings" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Net spending" }));
  await user.click(screen.getByRole("button", { name: "Monthly spending columns" }));
  await user.click(screen.getByRole("checkbox", { name: "Refunds" }));
  expect(localStorage.getItem("fiscalfreak.table.overview.hidden")).toBeNull();
  expect(window.location.search).toBe("");
  await user.click(screen.getByRole("button", { name: "Exit demo" }));
  expect(screen.getByRole("button", { name: "Set up my household" })).toBeVisible();
  expect(load).not.toHaveBeenCalled();
});

test("a dashboard link resumes the saved page without loading reports", async () => {
  const load = watchDashboard();
  installDraft("accounts", {});
  renderPage("/#spending");
  expect(await screen.findByLabelText("Account name")).toHaveValue("Everyday");
  expect(load).not.toHaveBeenCalled();
});

test("a failed status check keeps the dashboard closed until a successful retry", async () => {
  const load = watchDashboard();
  server.use(
    http.get("/api/onboarding", () => new HttpResponse(null, { status: 503 }), { once: true }),
  );
  const { user } = renderPage("/#monthly");
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load household status");
  expect(load).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("tabpanel", { name: "Monthly" })).toBeVisible();
});

test("a demo household opens the requested dashboard tab", async () => {
  const demo = createOnboardingState({
    state: "demo",
    revision: 0,
    page: "household",
    draft: null,
  });
  server.use(http.get("/api/onboarding", () => HttpResponse.json(demo)));
  renderPage("/#groceries");
  expect(await screen.findByRole("tabpanel", { name: "Groceries" })).toBeVisible();
});
