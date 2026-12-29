import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test } from "vitest";
import { renderPage } from "./render";
import { server } from "./server";

test("opening a monthly total takes the selected month to Spending", async () => {
  const { user } = renderPage("/");
  await user.click(await screen.findByRole("link", { name: /View spending for Jan/ }));
  expect(await screen.findByRole("combobox", { name: "Spending month" })).toHaveValue("2026-01");
  expect(location.hash).toBe("#spending");
  expect(location.search).toContain("month=2026-01");
});
test("unavailable dashboards explain how to recover", async () => {
  server.use(http.get("/api/dashboard", () => new HttpResponse(null, { status: 503 })));
  renderPage("/");
  expect(await screen.findByRole("alert")).toHaveTextContent("Dashboard unavailable");
});
