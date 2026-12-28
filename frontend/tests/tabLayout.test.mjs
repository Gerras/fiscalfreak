import test from 'node:test'
import assert from 'node:assert/strict'
import { visibleTabs } from '../src/components/tabLayout.ts'

const widths = [85, 90, 110, 170, 100]
const fit = (width, current) => [...visibleTabs(widths, current, width, 44, 4)]

test('show the full row only when there is 16px of breathing room', () => {
  assert.deepEqual(fit(587, 3), [0, 1, 2, 3, 4])
  assert.deepEqual(fit(586.5, 3), [0, 1, 2, 3])
  assert.deepEqual(fit(571, 4), [0, 1, 2, 4])
})

test('switching sections never changes the number of visible tabs at a fixed width', () => {
  for (let width = 120; width <= 600; width++) {
    const count = fit(width, 0).length
    for (const current of widths.keys()) assert.equal(fit(width, current).length, count)
  }
})

test('reserve space for the hamburger and keep the current section visible', () => {
  assert.deepEqual(fit(307, 4), [0, 4])
  assert.deepEqual(fit(307, 3), [0, 3])
  assert.deepEqual(fit(306, 3), [3])
  assert.deepEqual(fit(120, 3), [3])
})

test('each section is reachable as the row shrinks and grows', () => {
  for (const current of widths.keys()) {
    for (let width = 220; width <= 600; width++) {
      const row = fit(width, current)
      const used = row.reduce((total, i) => total + widths[i], 0) + 4 * (row.length - 1)
      assert(row.includes(current))
      assert(used + (row.length === widths.length ? 0 : 48) <= width)
    }
  }
})
