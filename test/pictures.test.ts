import assert from "node:assert/strict";
import { test } from "node:test";
import { pictureType } from "../src/pictures.ts";

const bytes = (...values: (number | string)[]) =>
  Buffer.concat(values.map((v) => (typeof v === "string" ? Buffer.from(v, "latin1") : Buffer.from([v]))));

test("picture types come from the file's first bytes", () => {
  assert.equal(pictureType(bytes(0x89, "PNG\r\n", 0x1a, "\n", "rest")), "image/png");
  assert.equal(pictureType(bytes(0xff, 0xd8, 0xff, 0xe0)), "image/jpeg");
  assert.equal(pictureType(bytes("GIF89a....")), "image/gif");
  assert.equal(pictureType(bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 ")), "image/webp");
  for (const fake of [bytes("<svg/>"), bytes("RIFF", 0, 0, 0, 0, "WAVE"), bytes("GIF90a"), Buffer.alloc(0)]) {
    assert.equal(pictureType(fake), null);
  }
});
