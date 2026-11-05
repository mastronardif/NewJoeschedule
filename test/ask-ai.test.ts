import assert from "node:assert/strict";
import { test } from "node:test";
import { AiAnswerError, buildPrompt, mockAskAi, parseAiList } from "../src/ask-ai.ts";

test("the prompt has the request in it and none of the notes", () => {
  const prompt = buildPrompt("a 3 row list of a boy planting a flower");
  assert.match(prompt, /Make a list for this request: a 3 row list of a boy planting a flower/);
  assert.doesNotMatch(prompt, /^#/m);
  assert.doesNotMatch(prompt, /\{task\}/);
});

test("an answer is read even when it's wrapped in fences or a sentence", () => {
  const json = '{"name": " Planting ", "rows": [{"text": "Dig a hole", "search": "boy digging"}, {"text": "Water it"}]}';
  for (const answer of [json, "```json\n" + json + "\n```", `Here you go:\n${json}\nEnjoy!`]) {
    assert.deepEqual(parseAiList(answer), {
      name: "Planting",
      rows: [{ text: "Dig a hole", search: "boy digging" }, { text: "Water it", search: "Water it" }],
    });
  }
});

test("an answer that isn't a usable list is refused", () => {
  const bad = [
    "Sorry, I can't help with that.",
    '{"name": "x"}',
    '{"name": "x", "rows": []}',
    '{"name": "", "rows": [{"text": "a"}]}',
    '{"name": "x", "rows": [{"search": "no text"}]}',
    '{"name": "x", "rows": "nope"}',
  ];
  for (const answer of bad) assert.throws(() => parseAiList(answer), AiAnswerError, answer);
});

test("the practice answer gives the rows asked for", async () => {
  const flower = parseAiList(await mockAskAi("give me a 3 row list of a boy planting a flower", 0));
  assert.equal(flower.name, "Planting a flower");
  assert.deepEqual(flower.rows.map((row) => row.text), ["Dig a hole", "Put the seed in", "Water the flower"]);
  // Each step's search starts with a different word, since Bing may only use the first one.
  assert.equal(new Set(flower.rows.map((row) => row.search.split(" ")[0])).size, 3);

  const teeth = parseAiList(await mockAskAi("a 4 step list for brushing teeth", 0));
  assert.equal(teeth.name, "Brushing teeth");
  assert.equal(new Set(teeth.rows.map((row) => row.search.split(" ")[0])).size, 4);
  assert.equal(parseAiList(await mockAskAi("going to the park", 0)).rows.length, 3);

  // Something it doesn't know gets general steps, with their own words first and last.
  const other = parseAiList(await mockAskAi("a 4 step list for riding a bike", 0));
  assert.equal(other.name, "riding a bike");
  assert.deepEqual(other.rows.map((row) => row.search), ["checklist", "riding a bike", "riding a bike", "thumbs up"]);
});
