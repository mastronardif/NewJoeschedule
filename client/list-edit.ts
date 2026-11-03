// The list editing rules, kept apart from the page so they can be tested.
// Each function returns a new { rows, selected } and leaves its input alone.
import type { Row } from "../shared/types.ts";

export type Edit = { rows: Row[]; selected: number };

export const blankRow = (): Row => ({ picture: "", video: "", text: "" });

export const isBlank = (row: Row) => !row.picture && !row.video && !row.text;

export const withoutBlanks = (rows: readonly Row[]) => rows.filter((row) => !isBlank(row));

// There's always a blank row at the bottom to point at.
function withBlankAtEnd(rows: Row[]) {
  const last = rows[rows.length - 1];
  if (!last || !isBlank(last)) rows.push(blankRow());
  return rows;
}

// Point and shoot: copy the whole row (picture, video and text) into the selected row.
// The selection stays where it was; you point at the next row yourself.
export function shootRow(rows: readonly Row[], selected: number, item: Row): Edit {
  const next = [...rows];
  next[selected] = { ...item };
  return { rows: withBlankAtEnd(next), selected };
}

// Changes fields of the selected row and stays on it, such as adding a video link.
export function updateRow(rows: readonly Row[], selected: number, changes: Partial<Row>): Edit {
  const next = [...rows];
  next[selected] = { ...(next[selected] ?? blankRow()), ...changes };
  return { rows: withBlankAtEnd(next), selected };
}

// The arrow: copy the ticked rows in from the selected row on. They fill blank rows and go in
// above anything else, so nothing is overwritten. The selection stays where it was.
export function placeMany(rows: readonly Row[], selected: number, items: readonly Row[]): Edit {
  const next = [...rows];
  let at = selected;
  for (const item of items) {
    const target = next[at];
    if (target && !isBlank(target)) next.splice(at, 0, { ...item });
    else next[at] = { ...item };
    at += 1;
  }
  return { rows: withBlankAtEnd(next), selected };
}

export function insertRow(rows: readonly Row[], selected: number): Edit {
  const next = [...rows];
  next.splice(selected, 0, blankRow());
  return { rows: next, selected };
}

// Takes the row out and keeps it for pasting. A list always keeps one row to point at.
export function cutRow(rows: readonly Row[], selected: number): Edit & { clipboard: Row } {
  const next = [...rows];
  const [clipboard] = next.splice(selected, 1);
  if (next.length === 0) next.push(blankRow());
  return { rows: next, selected: Math.min(selected, next.length - 1), clipboard };
}

// Fills the selected row if it's blank. Otherwise goes in above it, so nothing is lost.
export function pasteRow(rows: readonly Row[], selected: number, clipboard: Row): Edit {
  const next = [...rows];
  if (isBlank(next[selected] ?? blankRow())) next[selected] = clipboard;
  else next.splice(selected, 0, clipboard);
  return { rows: next, selected };
}

// Dragging: the selection follows the row that moved.
export function moveRow(rows: readonly Row[], from: number, to: number): Edit {
  const next = [...rows];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row);
  return { rows: next, selected: to };
}
