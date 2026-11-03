import assert from "node:assert/strict";
import { test } from "node:test";
import { youTubeId, youTubeThumbnail } from "../shared/links.ts";
import { videoInfo } from "../src/video-info.ts";

const ID = "VwRMpaZxHbI";
const THUMBNAIL = `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`;

test("YouTube ids are found in the usual link shapes", () => {
  for (const link of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
  ]) {
    assert.equal(youTubeId(link), ID, link);
  }
  for (const link of ["https://www.youtube.com/", "https://notyoutube.com/watch?v=VwRMpaZxHbI", "not a link"]) {
    assert.equal(youTubeId(link), null, link);
  }
  assert.equal(youTubeThumbnail(`https://youtu.be/${ID}`), THUMBNAIL);
});

test("a YouTube link gets its title and thumbnail", async () => {
  const asked: string[] = [];
  const info = await videoInfo(`https://www.youtube.com/watch?v=${ID}`, async (url) => {
    asked.push(url);
    return { title: " More than a Feeling Guitar ", thumbnail_url: "https://elsewhere.example/x.jpg" };
  });
  assert.deepEqual(info, { title: "More than a Feeling Guitar", picture: THUMBNAIL });
  assert.equal(asked.length, 1);
  assert.ok(asked[0].startsWith("https://www.youtube.com/oembed?format=json&url="));
});

test("if YouTube doesn't answer, the thumbnail still comes through", async () => {
  const info = await videoInfo(`https://youtu.be/${ID}`, async () => {
    throw new Error("offline");
  });
  assert.deepEqual(info, { title: "", picture: THUMBNAIL });
});

test("a Vimeo link uses the picture Vimeo reports, if it's https", async () => {
  const vimeo = "https://vimeo.com/76979871";
  const good = await videoInfo(vimeo, async () => ({ title: "Clip", thumbnail_url: "https://i.vimeocdn.com/a.jpg" }));
  assert.deepEqual(good, { title: "Clip", picture: "https://i.vimeocdn.com/a.jpg" });
  const insecure = await videoInfo(vimeo, async () => ({ title: "Clip", thumbnail_url: "http://i.vimeocdn.com/a.jpg" }));
  assert.deepEqual(insecure, { title: "Clip", picture: "" });
});

test("links from other sites are never fetched", async () => {
  for (const link of ["https://example.com/v.mp4", "http://www.youtube.com/watch?v=VwRMpaZxHbI", "https://youtube.com.evil.example/x", ""]) {
    const info = await videoInfo(link, async () => {
      throw new Error(`should not fetch for ${link}`);
    });
    assert.equal(info, null, link);
  }
});
