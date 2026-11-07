// Runs the real app against a throwaway database, so development data is safe.
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import { createApp } from "../src/app.ts";
import { AiUnavailableError } from "../src/ask-ai.ts";
import { createPool, createStore } from "../src/store.ts";
import { SAMPLE_CATEGORIES, SAMPLE_LISTS } from "../src/sample-data.ts";

const TEST_DB = "joeschedule_test";

// The smallest valid PNG: one transparent pixel.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);


let pool: Pool;
let server: Server;
let base: string;
const aiPrompts: string[] = [];

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  // Tests check the shapes themselves, including responses that shouldn't match the types.
  return { status: response.status, body: (text ? JSON.parse(text) : null) as any };
}

async function resetDatabase(name: string) {
  const admin = createPool(process.env.DB_NAME);
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
}

before(async () => {
  await resetDatabase(TEST_DB);
  pool = createPool(TEST_DB);
  const store = createStore(pool);
  await store.migrate();
  await store.seedIfEmpty();
  await store.seedIfEmpty();
  await new Promise<void>((resolve) => {
    const fakeSearch = async (words: string, page: number) => {
      if (words === "broken") throw new Error("Bing is down");
      if (words === "alike") return { results: ["a", "b"].map((id) => ({ picture: `https://tse1.mm.bing.net/th?id=${id}` })), hasMore: false };
      return { results: [{ picture: `https://tse1.mm.bing.net/th?id=${words}${page}` }], hasMore: page < 2 };
    };
    const fakeVideos = async (words: string) => {
      if (words === "broken") throw new Error("YouTube is down");
      return { results: [{ picture: "https://i.ytimg.com/vi/acEaNz3n56I/hqdefault.jpg", video: "https://www.youtube.com/watch?v=acEaNz3n56I", text: words }], hasMore: false };
    };
    const fakeThumbnail = async () => PNG;
    const fakeVideoInfo = async (link: string) =>
      link.includes("youtube.com") ? { title: "A video", picture: "https://i.ytimg.com/vi/x/hqdefault.jpg" } : null;
    // "broken" fails, "nonsense" never answers with a list, and anything else gets two rows.
    const fakeAskAi = async (prompt: string, task: string) => {
      if (task === "broken") throw new Error("The gateway is down");
      if (task === "capped") throw new AiUnavailableError("The AI has reached today's limit. Try again tomorrow.");
      aiPrompts.push(prompt);
      if (task === "nonsense") return "I can't make a list from that.";
      if (task === "alike") return JSON.stringify({ name: "Alike", rows: ["1", "2", "3"].map((text) => ({ text, search: "alike" })) });
      return JSON.stringify({ name: "Planting", rows: [{ text: "Dig a hole", search: "dig" }, { text: "Water it", search: "broken" }] });
    };
    server = createApp(store, {
      videoInfo: fakeVideoInfo, searchPictures: fakeSearch, searchVideos: fakeVideos, fetchThumbnail: fakeThumbnail, askAi: fakeAskAi, realAi: false,
    }).listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

const sampleRow = { picture: "samples/soap.svg", video: "https://www.youtube.com/watch?v=x", text: "Wash" };

test("the sample data loads once", async () => {
  const { body } = await call("GET", "api/lists");
  assert.equal(body.length, SAMPLE_CATEGORIES.length + SAMPLE_LISTS.length);
});

test("a saved list comes back the same, in order", async () => {
  const rows = [
    sampleRow,
    { picture: "", video: "", text: "Text only" },
    { picture: "https://i.ebayimg.com/images/g/fRQAAeSw9Wpq1dOq/s-l1600.webp", video: "", text: "" },
    { picture: "", video: "https://youtu.be/x", text: "" },
  ];
  const created = await call("POST", "api/lists", { name: " Morning ", group: "Routines", rows });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, "Morning");

  const reopened = await call("GET", `api/lists/${created.body.id}`);
  assert.deepEqual(reopened.body.rows, rows);
  assert.equal(reopened.body.group, "Routines");
});

test("saving again replaces the rows and their order", async () => {
  const { body: { id } } = await call("POST", "api/lists", {
    name: "Reorder",
    rows: [{ text: "a" }, { text: "b" }, { text: "c" }],
  });
  const updated = await call("PUT", `api/lists/${id}`, {
    name: "Renamed",
    group: "New group",
    rows: [{ text: "c" }, { text: "a" }],
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.name, "Renamed");
  assert.deepEqual(updated.body.rows.map((row: { text: string }) => row.text), ["c", "a"]);

  const { body: summaries } = await call("GET", "api/lists");
  assert.equal(summaries.find((item: { id: string }) => item.id === id).rowCount, 2);
});

test("deleting a list removes it", async () => {
  const { body: { id } } = await call("POST", "api/lists", { name: "Gone", rows: [sampleRow] });
  assert.equal((await call("DELETE", `api/lists/${id}`)).status, 204);
  assert.equal((await call("GET", `api/lists/${id}`)).status, 404);
  assert.equal((await call("DELETE", `api/lists/${id}`)).status, 404);
});

test("categories can be read but not changed", async () => {
  const { body: summaries } = await call("GET", "api/lists");
  const category = summaries.find((item: { kind: string }) => item.kind === "category");
  assert.equal((await call("GET", `api/lists/${category.id}`)).status, 200);
  assert.equal((await call("PUT", `api/lists/${category.id}`, { name: "Changed" })).status, 409);
  assert.equal((await call("DELETE", `api/lists/${category.id}`)).status, 409);

  const { body: unchanged } = await call("GET", `api/lists/${category.id}`);
  assert.equal(unchanged.name, category.name);
  assert.equal(unchanged.rows.length, category.rowCount);
});

test("a failed update leaves the list as it was", async () => {
  const { body: { id } } = await call("POST", "api/lists", { name: "Keep", rows: [sampleRow] });
  const bad = await call("PUT", `api/lists/${id}`, { name: "Keep", rows: [{ picture: "javascript:alert(1)" }] });
  assert.equal(bad.status, 400);
  assert.equal((await call("GET", `api/lists/${id}`)).body.rows.length, 1);
});

test("bad input is refused", async () => {
  const bad = [
    {},
    { name: "   " },
    { name: 5 },
    { name: "x".repeat(201) },
    { name: "x", rows: "nope" },
    { name: "x", rows: [{ picture: "javascript:alert(1)" }] },
    { name: "x", rows: [{ picture: "samples/../../etc/passwd" }] },
    { name: "x", rows: [{ picture: "http://example.com/a.png" }] },
    { name: "x", rows: [{ video: "javascript:alert(1)" }] },
    { name: "x", rows: [{ video: "samples/soap.svg" }] },
    { name: "x", rows: [{ video: "http://example.com/v" }] },
    { name: "x", rows: [{ text: 5 }] },
    { name: "x", rows: Array(501).fill({ text: "x" }) },
  ];
  for (const body of bad) {
    assert.equal((await call("POST", "api/lists", body)).status, 400, JSON.stringify(body).slice(0, 60));
  }
});

test("malformed JSON gets a clean error", async () => {
  const response = await fetch(`${base}api/lists`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{not json",
  });
  assert.equal(response.status, 400);
});

test("ids that can't exist are not found", async () => {
  for (const id of ["abc", "0", "-1", "1;drop", "9".repeat(40), "99999999"]) {
    assert.equal((await call("GET", `api/lists/${id}`)).status, 404, id);
  }
  assert.equal((await call("GET", "api/nothing")).status, 404);
});

test("the page and its files are served", async () => {
  for (const path of ["", "build/app.js", "style.css", "view.html", "view.css", "build/view.js", "samples/soap.svg"]) {
    assert.equal((await fetch(base + path)).status, 200, path);
  }
});

test("a database from before videos keeps its rows, without the old label", async () => {
  const name = "joeschedule_upgrade_test";
  await resetDatabase(name);
  const oldPool = createPool(name);
  try {
    // The schema as it was in the first version.
    await oldPool.query(`
      CREATE TABLE lists (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        kind text NOT NULL DEFAULT 'list' CHECK (kind IN ('list', 'category')),
        group_name text NOT NULL DEFAULT '',
        name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE list_rows (
        list_id bigint NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
        position integer NOT NULL,
        media text NOT NULL DEFAULT '',
        text text NOT NULL DEFAULT '',
        label text NOT NULL DEFAULT '',
        PRIMARY KEY (list_id, position)
      );
      INSERT INTO lists (name) VALUES ('Old');
      INSERT INTO list_rows (list_id, position, media, text, label) VALUES (1, 0, 'samples/soap.svg', 'Wash', '7:00pm');
    `);
    const store = createStore(oldPool);
    await store.migrate();
    await store.migrate();
    const list = await store.getList("1");
    assert.deepEqual(list?.rows, [{ picture: "samples/soap.svg", video: "", text: "Wash" }]);
  } finally {
    await oldPool.end();
  }
});

test("video info comes back for video links and is refused for others", async () => {
  const link = encodeURIComponent("https://www.youtube.com/watch?v=VwRMpaZxHbI");
  const found = await call("GET", `api/video-info?link=${link}`);
  assert.equal(found.status, 200);
  assert.deepEqual(found.body, { title: "A video", picture: "https://i.ytimg.com/vi/x/hqdefault.jpg" });

  assert.equal((await call("GET", `api/video-info?link=${encodeURIComponent("https://example.com/x")}`)).status, 400);
  assert.equal((await call("GET", "api/video-info")).status, 400);
});


async function upload(body: Buffer, type = "image/png") {
  const response = await fetch(`${base}api/pictures`, { method: "POST", headers: { "Content-Type": type }, body: new Uint8Array(body) });
  return { status: response.status, body: await response.json() };
}

test("a pasted picture is saved once and served back exactly", async () => {
  const first = await upload(PNG);
  assert.equal(first.status, 201);
  assert.match(first.body.picture, /^pictures\/\d+$/);
  assert.deepEqual((await upload(PNG, "application/octet-stream")).body, first.body);

  const served = await fetch(base + first.body.picture);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "image/png");
  assert.match(served.headers.get("cache-control") ?? "", /immutable/);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), PNG);

  const saved = await call("POST", "api/lists", { name: "Tab", rows: [{ picture: first.body.picture, text: "Tab" }] });
  assert.equal(saved.status, 201);
  assert.equal(saved.body.rows[0].picture, first.body.picture);
});

test("only real pictures under 5 MB are saved", async () => {
  assert.equal((await upload(Buffer.from("<svg onload=alert(1)>"), "image/png")).status, 400);
  assert.equal((await upload(Buffer.alloc(0))).status, 400);
  const tooBig = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
  assert.equal((await upload(tooBig)).status, 413);
  assert.equal((await fetch(`${base}pictures/99999999`)).status, 404);
  assert.equal((await fetch(`${base}pictures/abc`)).status, 404);
});

test("picture search returns rows and pages, and reports when Bing fails", async () => {
  const first = await call("GET", "api/picture-search?q=dogs");
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { page: 1, results: [{ picture: "https://tse1.mm.bing.net/th?id=dogs1" }], hasMore: true });
  assert.equal((await call("GET", "api/picture-search?q=dogs&page=2")).body.hasMore, false);
  assert.equal((await call("GET", "api/picture-search?q=")).status, 400);
  assert.equal((await call("GET", "api/picture-search?q=dogs&page=0")).status, 400);
  assert.equal((await call("GET", "api/picture-search?q=dogs&page=x")).status, 400);
  assert.equal((await call("GET", "api/picture-search?q=broken")).status, 502);
});

test("video search returns rows with a video, picture and title, and reports when YouTube fails", async () => {
  const found = await call("GET", "api/video-search?q=guitar%20tabs");
  assert.equal(found.status, 200);
  assert.deepEqual(found.body, {
    page: 1,
    results: [{ picture: "https://i.ytimg.com/vi/acEaNz3n56I/hqdefault.jpg", video: "https://www.youtube.com/watch?v=acEaNz3n56I", text: "guitar tabs" }],
    hasMore: false,
  });
  assert.equal((await call("GET", "api/video-search?q=")).status, 400);
  assert.equal((await call("GET", `api/video-search?q=${"x".repeat(101)}`)).status, 400);
  const broken = await call("GET", "api/video-search?q=broken");
  assert.equal(broken.status, 502);
  assert.match(broken.body.error, /YouTube/);
});

test("the AI's rows come back with the first picture for each step", async () => {
  const made = await call("POST", "api/ask-ai", { ask: " a 2 row list of planting " });
  assert.equal(made.status, 200);
  assert.deepEqual(made.body, {
    name: "Planting",
    rows: [
      { picture: "https://tse1.mm.bing.net/th?id=dig1", video: "", text: "Dig a hole", search: "dig" },
      // Its picture search failed, so it keeps its text with no picture.
      { picture: "", video: "", text: "Water it", search: "broken" },
    ],
  });
  assert.match(aiPrompts.at(-1) ?? "", /request: a 2 row list of planting$/m);
});

test("AI rows that search alike words get different pictures while there are enough", async () => {
  const { body } = await call("POST", "api/ask-ai", { ask: "alike" });
  assert.deepEqual(body.rows.map((row: { picture: string }) => row.picture.split("id=")[1]), ["a", "b", "a"]);
});

test("the AI route refuses bad asks and reports when the AI fails", async () => {
  assert.equal((await call("POST", "api/ask-ai", { ask: "  " })).status, 400);
  assert.equal((await call("POST", "api/ask-ai", {})).status, 400);
  assert.equal((await call("POST", "api/ask-ai", { ask: "x".repeat(301) })).status, 400);
  assert.equal((await call("POST", "api/ask-ai", { ask: 5 })).status, 400);

  const down = await call("POST", "api/ask-ai", { ask: "broken" });
  assert.equal(down.status, 502);
  assert.match(down.body.error, /isn't available/);
  assert.match((await call("POST", "api/ask-ai", { ask: "capped" })).body.error, /today's limit/);

  const before = aiPrompts.length;
  const nonsense = await call("POST", "api/ask-ai", { ask: "nonsense" });
  assert.equal(nonsense.status, 502);
  assert.match(nonsense.body.error, /Couldn't make a list/);
  assert.equal(aiPrompts.length - before, 2, "asked once more before giving up");
});

test("a search picture is copied only from Bing's picture servers", async () => {
  const saved = await call("POST", "api/pictures/from-search", { link: "https://tse1.mm.bing.net/th?id=x" });
  assert.equal(saved.status, 201);
  assert.match(saved.body.picture, /^pictures\/\d+$/);
  for (const link of ["https://example.com/x.png", "http://tse1.mm.bing.net/th?id=x", "https://192.168.1.1/x", "https://tse1.mm.bing.net.evil.com/x", ""]) {
    assert.equal((await call("POST", "api/pictures/from-search", { link })).status, 400, link);
  }
});

test("the AI button can tell whether its answers are real", async () => {
  // The tests use a fake AI, so the server reports practice answers unless told otherwise.
  assert.deepEqual((await call("GET", "api/ask-ai")).body, { real: false });
});
