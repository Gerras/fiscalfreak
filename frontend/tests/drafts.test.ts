import { expect, test } from "vitest";
import { cadDraft, cadToCents, requiredCad, requiredDate } from "../src/forms/drafts";

test("blank, zero and unfinished decimals stay distinct", () => {
  expect(cadToCents("")).toBeNull();
  expect(cadToCents("0")).toBe(0);
  expect(cadToCents("-0.00")).toBe(0);
  expect(requiredCad({ value: "0" })).toBeUndefined();
  expect(requiredCad({ value: "" })).toBe("Enter an amount in CAD.");
  for (const value of ["2.", "-", ".", " ", "1e2", "2.001", "2,000", "90071992547409.92"]) {
    expect(cadToCents(value)).toBeUndefined();
    expect(requiredCad({ value })).toBeDefined();
  }
});

test("CAD drafts round-trip exact cents including the safe integer limits", () => {
  expect(cadToCents(".29")).toBe(29);
  expect(cadToCents("2.5")).toBe(250);
  expect(cadToCents("0001.05")).toBe(105);
  expect(cadDraft(null)).toBe("");
  expect(cadDraft(0)).toBe("0.00");
  expect(cadDraft(-1)).toBe("-0.01");
  for (const cents of [1, 29, 250000, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER]) {
    expect(cadToCents(cadDraft(cents))).toBe(cents);
  }
});

test("calendar validation accepts leap days and rejects date rollover", () => {
  expect(requiredDate({ value: "2028-02-29" })).toBeUndefined();
  expect(requiredDate({ value: "2027-02-29" })).toBeDefined();
  expect(requiredDate({ value: "2027-04-31" })).toBeDefined();
  expect(requiredDate({ value: "2027-3-01" })).toBeDefined();
});
