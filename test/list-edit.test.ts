import assert from "node:assert/strict";
import { test } from "node:test";
import type { Row } from "../shared/types.ts";
import {
  blankRow, cutRow, fillRow, insertRow, moveRow, pasteRow, placeMany, withoutBlanks,
} from "../client/list-edit.ts";

const row = (text: string): Row => ({ media: `samples/${text}.svg`, text, label: "" });
const texts = (rows: Row[]) => rows.map((item) => item.text);

test("filling a row points at the next one and adds a row at the end", () => {
  const { rows, selected } = fillRow([blankRow()], 0, row("a"));
  assert.deepEqual(texts(rows), ["a", ""]);
  assert.equal(selected, 1);
});

test("filling a row keeps text already typed there", () => {
  const typed = { media: "", text: "mine", label: "7:00pm" };
  const { rows } = fillRow([typed, blankRow()], 0, row("a"));
  assert.deepEqual(rows[0], { media: "samples/a.svg", text: "mine", label: "7:00pm" });
});

test("adding ticked pictures never overwrites a picture", () => {
  const { rows, selected } = placeMany([row("a"), blankRow(), row("b")], 0, [row("x"), row("y")]);
  assert.deepEqual(texts(rows), ["x", "y", "a", "", "b"]);
  assert.equal(selected, 2);
});

test("adding ticked pictures uses blank rows first", () => {
  const { rows } = placeMany([blankRow(), blankRow()], 0, [row("x"), row("y")]);
  assert.deepEqual(texts(rows), ["x", "y", ""]);
});

test("insert adds a blank row at the selected row", () => {
  assert.deepEqual(texts(insertRow([row("a"), row("b")], 1).rows), ["a", "", "b"]);
});

test("cut and paste moves a row", () => {
  const start = [row("a"), row("b"), row("c")];
  const { rows, clipboard } = cutRow(start, 0);
  assert.deepEqual(texts(rows), ["b", "c"]);
  assert.deepEqual(texts(pasteRow(rows, 1, clipboard).rows), ["b", "a", "c"]);
});

test("cutting the last row leaves one blank row to point at", () => {
  const { rows, selected } = cutRow([row("a")], 0);
  assert.deepEqual(rows, [blankRow()]);
  assert.equal(selected, 0);
});

test("cutting the bottom row points at the new bottom row", () => {
  assert.equal(cutRow([row("a"), row("b")], 1).selected, 0);
});

test("paste fills a blank row instead of adding one", () => {
  assert.deepEqual(texts(pasteRow([row("a"), blankRow()], 1, row("x")).rows), ["a", "x"]);
});

test("dragging moves the row and the selection follows it", () => {
  const { rows, selected } = moveRow([row("a"), row("b"), row("c")], 0, 2);
  assert.deepEqual(texts(rows), ["b", "c", "a"]);
  assert.equal(selected, 2);
});

test("blank rows are left out when saving", () => {
  assert.deepEqual(texts(withoutBlanks([blankRow(), row("a"), blankRow()])), ["a"]);
});

test("the edits leave the original rows alone", () => {
  const start = Object.freeze([row("a"), row("b")]);
  fillRow(start, 0, row("x"));
  insertRow(start, 0);
  cutRow(start, 0);
  pasteRow(start, 0, row("x"));
  moveRow(start, 0, 1);
});
