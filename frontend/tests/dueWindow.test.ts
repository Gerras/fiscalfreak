import { expect, test } from "vitest";
import { dueError, dueWindow } from "../src/setup/planValues";

test("an annual cycle starts with the planning month and includes the last day of month twelve", () => {
  expect(dueError("2026-12-01", "annual", "2026-12")).toBeUndefined();
  expect(dueError("2027-11-30", "annual", "2026-12")).toBeUndefined();
  expect(dueError("2026-11-30", "annual", "2026-12")).toContain("Dec 1, 2026 through Nov 30, 2027");
  expect(dueError("2027-12-01", "annual", "2026-12")).toContain("Dec 1, 2026 through Nov 30, 2027");
});

test("a quarterly payment window can cross a year boundary and include leap day", () => {
  expect(dueWindow("quarterly", "2027-12")).toBe("Dec 1, 2027 through Feb 29, 2028");
});

test("a monthly date can be earlier than today in the selected month", () => {
  expect(dueError("2024-02-02", "monthly", "2024-02")).toBeUndefined();
  expect(dueError("2024-03-01", "monthly", "2024-02")).toContain(
    "Feb 1, 2024 through Feb 29, 2024",
  );
});
