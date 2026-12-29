import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Dashboard, MonthlyData, SavingsData } from "../src/api/generated";
import { expect, test, withServer } from "./fixtures";

test.describe("empty database", () => {
  test.use({ mode: "empty" });

  test("starts without spending or saved plans and accepts a first save", async ({ page }) => {
    await page.goto("/");
    const overview = page.getByRole("tabpanel", { name: "Overview" });
    await expect(overview).toContainText("No entries to show.");

    const dashboard: Dashboard = await page.evaluate(() =>
      fetch("/api/dashboard").then((r) => r.json()),
    );
    expect(dashboard.periods).toEqual({});
    expect(dashboard.forecast.items).toEqual([]);

    // The legacy planner still projects example bill labels at read time.
    const monthly: MonthlyData = await page.evaluate(() =>
      fetch("/api/monthly").then((r) => r.json()),
    );
    expect(monthly.plans).toEqual({});
    expect(monthly.snapshot).toMatchObject({ asOf: "", cash: null, reserve: null, history: {} });
    expect(monthly.snapshot?.remaining.filter((amount) => amount !== null)).toEqual([]);

    const savings: SavingsData = await page.evaluate(() =>
      fetch("/api/savings").then((r) => r.json()),
    );
    expect(savings).toEqual({ revision: 0, plan: { accounts: [], allocations: [] } });
    const firstSave: SavingsData = {
      revision: 0,
      plan: { accounts: [{ name: "First account", amount: 1250 }], allocations: [] },
    };
    const saved = await page.evaluate(async (data) => {
      const response = await fetch("/api/savings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return response.json();
    }, firstSave);
    expect(saved).toEqual({ revision: 1 });
  });
});

test("removes the entire private directory when the callback fails", async () => {
  let folder = "";
  const failure = new Error("Controlled fixture failure");
  await expect(
    withServer("empty", async (_, directory) => {
      folder = directory;
      await access(join(folder, "finance.db"));
      await writeFile(join(folder, "backups", "sentinel"), "synthetic");
      throw failure;
    }),
  ).rejects.toBe(failure);
  await expect(access(folder)).rejects.toMatchObject({ code: "ENOENT" });
});
