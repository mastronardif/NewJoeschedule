import assert from "node:assert/strict";
import { test } from "node:test";
import { importRows, oldPictureLink, parseOldList } from "../src/old-library.ts";

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<data>
<description>
Ben&#39;s Choices
</description>

<row><picture>/cgi/ngfop/pics/temp/chutes.jpg</picture>
<name>
Chutes and ladders
</name>
</row>

<row><picture>/cgi/ngfop/members/Sussina/toilet-about.jpg</picture>
<name>

</name>
</row>

<row><name>
<MK_LISTBOX>sch173788.xml</MK_LISTBOX>
</name>
</row>

<row><picture></picture>
<name>
Salt &amp; pepper
</name>
</row>
</data>`;

test("reads an old list's name and rows, skipping rows that point at other lists", () => {
  assert.deepEqual(parseOldList(XML), {
    name: "Ben's Choices",
    rows: [
      { picture: "/cgi/ngfop/pics/temp/chutes.jpg", text: "Chutes and ladders" },
      { picture: "/cgi/ngfop/members/Sussina/toilet-about.jpg", text: "" },
      { picture: "", text: "Salt & pepper" },
    ],
  });
});

test("old picture paths become https links on the old site", () => {
  assert.equal(oldPictureLink("/cgi/ngfop/pics/k2.jpg"), "https://www.joeschedule.com/cgi/ngfop/pics/k2.jpg");
  assert.equal(oldPictureLink("http://example.com/a.gif"), "https://example.com/a.gif");
});

test("imports rows: saves pictures, adds known words, and reports missing pictures", async () => {
  const { rows: oldRows } = parseOldList(XML);
  const saved: string[] = [];
  const { rows, missing } = await importRows(oldRows, async (link) => {
    saved.push(link);
    return link.endsWith("chutes.jpg") ? null : `pictures/${saved.length}`;
  });
  assert.deepEqual(saved, [
    "https://www.joeschedule.com/cgi/ngfop/pics/temp/chutes.jpg",
    "https://www.joeschedule.com/cgi/ngfop/members/Sussina/toilet-about.jpg",
  ]);
  assert.deepEqual(rows, [
    { picture: "", video: "", text: "Chutes and ladders" },
    { picture: "pictures/2", video: "", text: "Toilet" },
    { picture: "", video: "", text: "Salt & pepper" },
  ]);
  assert.deepEqual(missing, ["/cgi/ngfop/pics/temp/chutes.jpg"]);
});
