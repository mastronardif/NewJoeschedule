import assert from "node:assert/strict";
import { test } from "node:test";
import { splitRows, wrapText } from "../client/list-picture.ts";

const numbers = (count: number) => Array.from({ length: count }, (_, i) => i + 1);
const sizes = (count: number, most?: number) => splitRows(numbers(count), most).map((part) => part.length);

test("long lists are split into as few pictures as possible, with the rows spread evenly", () => {
  assert.deepEqual(sizes(0), []);
  assert.deepEqual(sizes(1), [1]);
  assert.deepEqual(sizes(8), [8]);
  assert.deepEqual(sizes(9), [5, 4]);
  assert.deepEqual(sizes(17), [6, 6, 5]);
  assert.deepEqual(splitRows(numbers(5), 2), [[1, 2], [3, 4], [5]]);
});

// Every letter is 1 wide, so widths are easy to count.
const measure = (text: string) => text.length;

test("text wraps by words, keeps its own line breaks, and breaks a word too long for a line", () => {
  assert.deepEqual(wrapText("Brush your teeth", 10, measure), ["Brush your", "teeth"]);
  assert.deepEqual(wrapText("Wake up\nGet  dressed", 20, measure), ["Wake up", "Get dressed"]);
  assert.deepEqual(wrapText("go https://example.com/abc", 8, measure), ["go", "https://", "example.", "com/abc"]);
  assert.deepEqual(wrapText("", 10, measure), []);
});
