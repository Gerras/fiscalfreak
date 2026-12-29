import assert from "node:assert/strict";
import test from "node:test";
import { clearTableParams, readTableParams } from "../src/components/table/tableParams.ts";

const initial = { id: "date", desc: true };
const read = (query) => readTableParams(query, "transactions", ["date", "amount"], initial);

test("each table keeps a separate page and sort in a bookmark", () => {
  const query = "?t.review.page=3&t.transactions.page=2&t.transactions.sort=-amount";
  assert.deepEqual(read(query), { page: 2, sort: { id: "amount", desc: true } });
  assert.deepEqual(readTableParams(query, "review", ["amount"]), { page: 3, sort: undefined });
  assert.equal(read("?t.transactions.sort=date").sort.desc, false);
});

test("invalid pages and unknown sort fields fall back to safe defaults", () => {
  for (const page of ["0", "-1", "4.5", "Infinity", "abc", "10000001"]) {
    assert.deepEqual(read("?t.transactions.sort=unknown&t.transactions.page=" + page), {
      page: 1,
      sort: initial,
    });
  }
});

test("leaving a tab clears table options but preserves unrelated parameters", () => {
  const params = new URLSearchParams(
    "month=2026-03&t.review.page=3&t.review.sort=date&view=compact",
  );
  clearTableParams(params);
  assert.equal(params.toString(), "month=2026-03&view=compact");
});
