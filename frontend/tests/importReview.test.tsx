import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, expect, test } from "vitest";
import { dashboard } from "./fixtures";
import * as ImportDriver from "./importDriver";
import {
  createImportResult,
  installImports,
  installMultipart,
  installReviewPages,
} from "./importFixtures";
import { renderPage } from "./render";
import { server } from "./server";

beforeAll(installMultipart);

test("reviewing the results opens the current queue and updated count", async () => {
  installImports();
  server.use(
    http.post("/api/imports/commit", () => {
      server.use(
        http.get("/api/dashboard", () => HttpResponse.json({ ...dashboard, review_count: 2 })),
      );
      return HttpResponse.json(createImportResult());
    }),
  );
  const { user, dialog, choose } = await ImportDriver.open();
  await choose([new File(["bank"], "bank.csv")]);
  await user.click(await dialog.findByRole("button", { name: "Import 1 file" }));
  await user.click(await screen.findByRole("button", { name: "Review transactions" }));
  expect(await screen.findByRole("tab", { name: "Review (2)" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(await screen.findByRole("table", { name: "Needs attention" })).toHaveTextContent(
    "Mystery charge",
  );
});

test.each([
  { action: "Review transactions", queue: "Needs attention", range: "1–25 of 26" },
  { action: "Done", queue: "Pending", range: "26–26 of 26" },
])(
  "$action after importing on Pending opens $queue at $range",
  async ({ action, queue, range }) => {
    installImports();
    installReviewPages();
    const { user } = renderPage("/#review");
    await user.click(await screen.findByRole("button", { name: "Pending (26)" }));
    await user.click(await screen.findByRole("button", { name: "Next page" }));
    expect(await screen.findByText("26–26 of 26")).toBeVisible();
    const { dialog, choose } = await ImportDriver.openDialog(user);
    await choose([new File(["bank"], "bank.csv")]);
    await user.click(await dialog.findByRole("button", { name: "Import 1 file" }));
    await user.click(await screen.findByRole("button", { name: action }));
    expect(await screen.findByRole("table", { name: queue })).toBeVisible();
    expect(await screen.findByText(range)).toBeVisible();
  },
);
