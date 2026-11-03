import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetSearches, isBingThumbnail, parseBingResults, searchPictures } from "../src/picture-search.ts";

const result = (turl: string) =>
  `<a class="iusc" m="${JSON.stringify({ murl: "https://elsewhere.example/big.jpg", turl }).replace(/"/g, "&quot;").replace(/&(?!quot;)/g, "&amp;")}">`;

test("thumbnails are read from Bing's results page, once each", () => {
  const html = result("https://ts2.mm.bing.net/th?id=OIP.a&pid=15.1") + result("https://tse1.mm.bing.net/th?id=b")
    + result("https://ts2.mm.bing.net/th?id=OIP.a&pid=15.1") + `<div m="{not json}">` + result("https://evil.example/x.jpg");
  assert.deepEqual(parseBingResults(html), ["https://ts2.mm.bing.net/th?id=OIP.a&pid=15.1", "https://tse1.mm.bing.net/th?id=b"]);
});

test("only Bing's https picture servers count as thumbnails", () => {
  for (const ok of ["https://ts2.mm.bing.net/th?id=x", "https://tse4.mm.bing.net/th?id=x", "https://th.bing.com/th/id/x"]) {
    assert.ok(isBingThumbnail(ok), ok);
  }
  for (const bad of ["http://ts2.mm.bing.net/th", "https://mm.bing.net.evil.com/x", "https://bing.com/x", "not a link"]) {
    assert.equal(isBingThumbnail(bad), false, bad);
  }
});

const pageOf = (ids: number[]) => ids.map((i) => result(`https://tse1.mm.bing.net/th?id=${i}`)).join("");
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

test("pages come from the pictures already found, and Bing is asked for more only when needed", async () => {
  forgetSearches();
  const asked: string[] = [];
  // Like Bing: 100 pictures, an empty answer, 40 more of which 10 repeat, then nothing new.
  const answers = [pageOf(range(0, 100)), "", pageOf(range(90, 130)), pageOf(range(0, 50)), "", ""];
  const bing = async (url: string) => {
    asked.push(url);
    return answers[asked.length - 1] ?? "";
  };
  const search = (page: number) => searchPictures("red bus", page, bing, 0);

  const one = await search(1);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /\/images\/search\?q=red%20bus&adlt=strict&first=1$/);
  assert.equal(one.results.length, 30);
  assert.deepEqual(one.results[0], { picture: "https://tse1.mm.bing.net/th?id=0" });
  assert.equal(one.hasMore, true);

  const three = await search(3);
  assert.equal(asked.length, 1);
  assert.equal(three.results[0].picture, "https://tse1.mm.bing.net/th?id=60");

  const four = await search(4);
  assert.equal(asked.length, 3);
  assert.match(asked[1], /\/images\/async\?q=red%20bus&adlt=strict&first=101&/);
  assert.deepEqual(four.results.map((r) => r.picture), range(90, 120).map((i) => `https://tse1.mm.bing.net/th?id=${i}`));

  const five = await search(5);
  assert.equal(asked.length, 6);
  assert.equal(five.results.length, 10);
  assert.equal(five.hasMore, false);
  assert.equal((await search(6)).results.length, 0);
  assert.equal(asked.length, 6);
});

test("an empty first answer is retried, and three empty answers end the search", async () => {
  forgetSearches();
  const answers = ["", pageOf(range(0, 35))];
  let calls = 0;
  const retried = await searchPictures("cup", 1, async () => answers[calls++] ?? "", 0);
  assert.equal(retried.results.length, 30);

  forgetSearches();
  calls = 0;
  const { results, hasMore } = await searchPictures("zzzz", 1, async () => {
    calls += 1;
    return "<html></html>";
  }, 0);
  assert.deepEqual(results, []);
  assert.equal(hasMore, false);
  assert.equal(calls, 3);
});
