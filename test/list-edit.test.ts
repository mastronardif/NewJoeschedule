import assert from "node:assert/strict";
import { test } from "node:test";
import type { Row } from "../shared/types.ts";
import { embedAddress, isPictureLink, isVideoFile, looksLikeVideo, vimeoId, WEB_LINK } from "../shared/links.ts";
import {
  blankRow, cutRow, insertRow, moveRow, pasteRow, placeMany, shootRow, updateRow, withoutBlanks,
} from "../client/list-edit.ts";

const row = (text: string): Row => ({ picture: `samples/${text}.svg`, video: "", text });
const texts = (rows: Row[]) => rows.map((item) => item.text);

test("shooting copies the whole row into the selected row, which stays selected", () => {
  const source = { picture: "samples/a.svg", video: "https://youtu.be/VwRMpaZxHbI", text: "a" };
  const { rows, selected } = shootRow([blankRow(), blankRow(), blankRow()], 1, source);
  assert.deepEqual(rows[1], source);
  assert.notEqual(rows[1], source);
  assert.equal(selected, 1);
  assert.equal(rows.length, 3);
});

test("shooting replaces everything in the row, including typed text and its video", () => {
  const typed = { picture: "samples/old.svg", video: "https://youtu.be/x", text: "mine" };
  const { rows } = shootRow([typed, blankRow()], 0, row("a"));
  assert.deepEqual(rows[0], row("a"));
});

test("shooting the bottom row keeps a blank row below it to point at", () => {
  const { rows, selected } = shootRow([row("a"), blankRow()], 1, row("b"));
  assert.deepEqual(texts(rows), ["a", "b", ""]);
  assert.equal(selected, 1);
});

test("updating a row changes only those fields and stays on the row", () => {
  const { rows, selected } = updateRow([row("a"), row("b")], 1, { video: "https://example.com/v" });
  assert.deepEqual(rows[1], { ...row("b"), video: "https://example.com/v" });
  assert.deepEqual(rows[0], row("a"));
  assert.equal(selected, 1);
});

test("filling the bottom row with a link or pasted picture keeps a blank row below it", () => {
  const { rows } = updateRow([row("a"), blankRow()], 1, { picture: "pictures/1" });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[2], blankRow());
});

test("a row with only a video isn't blank", () => {
  assert.equal(withoutBlanks([{ ...blankRow(), video: "https://example.com/v" }]).length, 1);
});

test("links must be https, and samples must be plain names", () => {
  assert.ok(isPictureLink("https://i.ebayimg.com/images/g/fRQAAeSw9Wpq1dOq/s-l1600.webp"));
  assert.ok(isPictureLink("samples/soap.svg"));
  assert.ok(isPictureLink("pictures/42"));
  assert.equal(isPictureLink("pictures/0"), false);
  assert.equal(isPictureLink("pictures/../x"), false);
  for (const bad of ["http://example.com/a.png", "javascript:alert(1)", "samples/../x.svg", "https://a b", "x"]) {
    assert.equal(isPictureLink(bad), false, bad);
  }
  assert.equal(WEB_LINK.test("samples/soap.svg"), false);
});

test("video links are recognised when dropped", () => {
  for (const link of ["https://www.youtube.com/watch?v=x", "https://youtu.be/x", "https://vimeo.com/1", "https://a.com/v.mp4"]) {
    assert.ok(looksLikeVideo(link), link);
  }
  for (const link of ["https://i.ebayimg.com/images/g/x/s-l1600.webp", "https://notyoutube.com/watch"]) {
    assert.equal(looksLikeVideo(link), false, link);
  }
});

test("adding ticked rows never overwrites a row, and the selection stays", () => {
  const { rows, selected } = placeMany([row("a"), blankRow(), row("b")], 0, [row("x"), row("y")]);
  assert.deepEqual(texts(rows), ["x", "y", "a", "", "b", ""]);
  assert.equal(selected, 0);
});

test("adding ticked rows uses blank rows first and copies whole rows", () => {
  const withVideo = { ...row("x"), video: "https://youtu.be/VwRMpaZxHbI" };
  const { rows } = placeMany([blankRow(), blankRow()], 0, [withVideo, row("y")]);
  assert.deepEqual(rows, [withVideo, row("y"), blankRow()]);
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
  shootRow(start, 0, row("x"));
  placeMany(start, 0, [row("x")]);
  updateRow(start, 0, { text: "x" });
  insertRow(start, 0);
  cutRow(start, 0);
  pasteRow(start, 0, row("x"));
  moveRow(start, 0, 1);
});

test("YouTube and Vimeo videos play in the page, and video files play directly", () => {
  assert.equal(embedAddress("https://www.youtube.com/watch?v=VwRMpaZxHbI"), "https://www.youtube-nocookie.com/embed/VwRMpaZxHbI?autoplay=1");
  assert.equal(embedAddress("https://vimeo.com/76979871"), "https://player.vimeo.com/video/76979871?autoplay=1");
  assert.equal(vimeoId("https://vimeo.com/channels/staffpicks"), null);
  assert.equal(embedAddress("https://example.com/v.mp4"), null);
  assert.ok(isVideoFile("https://example.com/v.mp4?x=1"));
  assert.equal(isVideoFile("http://example.com/v.mp4"), false);
});
