import assert from "node:assert/strict";
import { test } from "node:test";
import { clampWidths, COLLAPSED, MIN } from "../client/columns.ts";

test("column widths stay between each column's smallest width and what fits", () => {
  // Room to spare: the widths are kept as dragged.
  assert.deepEqual(clampWidths({ select: 250, source: 400 }, 1400, false), { select: 250, source: 400 });
  // Too narrow is raised to the smallest width.
  assert.deepEqual(clampWidths({ select: 50, source: 100 }, 1400, false), { select: MIN.select, source: MIN.source });
  // Too wide leaves the List column its smallest width.
  const wide = clampWidths({ select: 300, source: 2000 }, 1200, false);
  assert.equal(wide.source, 1200 - 300 - MIN.list);
  const greedy = clampWidths({ select: 2000, source: 300 }, 1200, false);
  assert.equal(greedy.select, 1200 - MIN.source - MIN.list);
});

test("a tucked-away Select column is a narrow strip, and Source can use the room", () => {
  assert.deepEqual(clampWidths({ select: 250, source: 700 }, 1200, true), { select: COLLAPSED, source: 700 });
  assert.equal(clampWidths({ select: 250, source: 2000 }, 1200, true).source, 1200 - COLLAPSED - MIN.list);
});
