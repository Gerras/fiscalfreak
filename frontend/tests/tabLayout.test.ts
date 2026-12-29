import { assert, test } from "vitest";
import { visibleTabs } from "../src/components/tabLayout.ts";

const widths = [85, 90, 110, 170, 100];
const visibleAt = (width: number, current: number) => [
  ...visibleTabs(widths, current, width, 44, 4),
];

test("show the full row only when there is 16px of breathing room", () => {
  assert.deepEqual(visibleAt(587, 3), [0, 1, 2, 3, 4]);
  assert.deepEqual(visibleAt(586.5, 3), [0, 1, 2, 3]);
  assert.deepEqual(visibleAt(571, 4), [0, 1, 2, 4]);
});

test("switching sections never changes the number of visible tabs at a fixed width", () => {
  for (let width = 120; width <= 600; width++) {
    const count = visibleAt(width, 0).length;
    for (const current of widths.keys()) {
      assert.equal(visibleAt(width, current).length, count);
    }
  }
});

test("reserve space for the hamburger and keep the current section visible", () => {
  assert.deepEqual(visibleAt(307, 4), [0, 4]);
  assert.deepEqual(visibleAt(307, 3), [0, 3]);
  assert.deepEqual(visibleAt(306, 3), [3]);
  assert.deepEqual(visibleAt(120, 3), [3]);
});

test("each section is reachable as the row shrinks and grows", () => {
  for (const current of widths.keys()) {
    for (let width = 220; width <= 600; width++) {
      const row = visibleAt(width, current);
      const used = row.reduce((total, i) => total + widths[i], 0) + 4 * (row.length - 1);
      assert.isTrue(row.includes(current));
      assert.isTrue(used + (row.length === widths.length ? 0 : 48) <= width);
    }
  }
});
