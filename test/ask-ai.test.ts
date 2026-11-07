import assert from "node:assert/strict";
import { test } from "node:test";
import { AiAnswerError, AiUnavailableError, buildPrompt, gatewayAskAi, mockAskAi, parseAiList } from "../src/ask-ai.ts";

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

// A stand-in for the gateway: records what it was sent and answers as told.
function fakeGateway(answer: () => Response) {
  const sent: { url: string; init: RequestInit }[] = [];
  const send = (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return answer();
  }) as typeof fetch;
  return { sent, send };
}

test("the gateway is sent the prompt with the key, as joeschedule, and its result comes back", async () => {
  const { sent, send } = fakeGateway(() => Response.json({ result: '{"name":"x","rows":[]}', session_id: "s", cost_usd: 0.01 }));
  const answer = await gatewayAskAi("http://ask-ai:8000/", "secret", send)("the prompt", "task");
  assert.equal(answer, '{"name":"x","rows":[]}');
  assert.equal(sent[0].url, "http://ask-ai:8000/ask");
  assert.equal((sent[0].init.headers as Record<string, string>)["X-Gateway-Key"], "secret");
  assert.deepEqual(JSON.parse(sent[0].init.body as string), { prompt: "the prompt", caller: "joeschedule", mode: "agent" });
});

test("gateway problems become messages the user can read", async () => {
  const ask = (answer: () => Response) => gatewayAskAi("http://ask-ai:8000", "k", fakeGateway(answer).send)("p", "t");
  await assert.rejects(ask(() => Response.json({ detail: "cap" }, { status: 429 })), (err: Error) =>
    err instanceof AiUnavailableError && /today's limit/.test(err.message));
  for (const status of [401, 500, 502, 501]) {
    await assert.rejects(ask(() => Response.json({ detail: "x" }, { status })), AiUnavailableError, String(status));
  }
  await assert.rejects(ask(() => { throw new TypeError("fetch failed"); }), AiUnavailableError);
  // An answer without a result is a bad answer, which gets asked for once more.
  await assert.rejects(ask(() => Response.json({ nope: 1 })), AiAnswerError);
});
