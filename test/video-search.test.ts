import assert from "node:assert/strict";
import { test } from "node:test";
import { parseYouTubeResults, searchVideos } from "../src/video-search.ts";

const video = (videoId: string, title: string) => ({ videoRenderer: { videoId, title: { runs: [{ text: title }] } } });
const page = (data: unknown) => `<script>var ytInitialData = ${JSON.stringify(data)};</script><script>more</script>`;

test("videos are read from YouTube's results page, once each, wherever they're nested", () => {
  const html = page({
    contents: [
      video("LRXRm0eMZZY", "Wonderwall | Tabs + Chords "),
      { shelf: { items: [video("acEaNz3n56I", "Easy TAB"), video("LRXRm0eMZZY", "again")] } },
      { channelRenderer: { channelId: "UC123" } },
      video("not-an-id", "bad id"),
      { videoRenderer: { videoId: "Ti91kS5CAfY", title: { simpleText: "Simple title" } } },
    ],
  });
  assert.deepEqual(parseYouTubeResults(html), [
    { picture: "https://i.ytimg.com/vi/LRXRm0eMZZY/hqdefault.jpg", video: "https://www.youtube.com/watch?v=LRXRm0eMZZY", text: "Wonderwall | Tabs + Chords" },
    { picture: "https://i.ytimg.com/vi/acEaNz3n56I/hqdefault.jpg", video: "https://www.youtube.com/watch?v=acEaNz3n56I", text: "Easy TAB" },
    { picture: "https://i.ytimg.com/vi/Ti91kS5CAfY/hqdefault.jpg", video: "https://www.youtube.com/watch?v=Ti91kS5CAfY", text: "Simple title" },
  ]);
});

test("long titles are cut, and broken pages give no videos", () => {
  const [one] = parseYouTubeResults(page({ a: video("acEaNz3n56I", "x".repeat(500)) }));
  assert.equal(one.text.length, 200);
  assert.deepEqual(parseYouTubeResults("<html>nothing</html>"), []);
  assert.deepEqual(parseYouTubeResults("<script>var ytInitialData = {broken;</script>"), []);
});

test("a search asks YouTube for the words, and a page without results data is an error", async () => {
  const asked: string[] = [];
  const found = await searchVideos("guitar tabs", async (url) => {
    asked.push(url);
    return page({ a: video("acEaNz3n56I", "Tab") });
  });
  assert.deepEqual(asked, ["https://www.youtube.com/results?search_query=guitar%20tabs"]);
  assert.equal(found.results.length, 1);
  assert.equal(found.hasMore, false);
  await assert.rejects(searchVideos("x", async () => "<html>Before you continue to YouTube</html>"));
});
