// The list editing rules, kept apart from the page so they can be tested.
// Each function returns a new { rows, selected } and leaves its input alone.
import type { Row } from "../shared/types.ts";

export type Edit = { rows: Row[]; selected: number };

export const blankRow = (): Row => ({ media: "", text: "", label: "" });

export const isBlank = (row: Row) => !row.media && !row.text && !row.label;

export const withoutBlanks = (rows: readonly Row[]) => rows.filter((row) => !isBlank(row));

function fill(row: Row, item: Row): Row {
  return { ...row, media: item.media, text: row.text || item.text };
}

// Point and shoot: put a picture in the selected row, then point at the next row.
export function fillRow(rows: readonly Row[], selected: number, item: Row): Edit {
  const next = [...rows];
  next[selected] = fill(next[selected] ?? blankRow(), item);
  if (selected + 1 === next.length) next.push(blankRow());
  return { rows: next, selected: selected + 1 };
}

// The arrow: add ticked pictures from the selected row on, without overwriting pictures.
export function placeMany(rows: readonly Row[], selected: number, items: readonly Row[]): Edit {
  let state: Edit = { rows: [...rows], selected };
  for (const item of items) {
    const target = state.rows[state.selected];
    const room = target?.media ? insertRow(state.rows, state.selected) : state;
    state = fillRow(room.rows, room.selected, item);
  }
  return state;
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
