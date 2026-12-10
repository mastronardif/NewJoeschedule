// Runs the real app against a throwaway database, so development data is safe.
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import { createApp } from "../src/app.ts";
import { AiUnavailableError } from "../src/ask-ai.ts";
import type { Message } from "../src/mail-gateway.ts";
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
const sentMail: Message[] = [];

// The signed-in owner's session cookie, made in before(). Every call sends it unless told otherwise.
let ownerCookie = "";
let ownerId = "";

async function call(method: string, path: string, body?: unknown, cookie = ownerCookie) {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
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
  // The owner, signed in. Adding the first admin gives them the lists made before login.
  ({ id: ownerId } = await store.addUser({ name: "Frank M", email: "owner@example.test", admin: true }));
  ownerCookie = `joeschedule_session=${await store.createSession(ownerId)}`;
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
    // MailGateway: "frank" and "mom" are contacts, and "down" fails to send.
    const fakeMail = {
      available: true,
      contacts: async () => ["frank", "mom"],
      send: async (message: Message) => {
        if (message.to === "down") throw new Error("MailGateway is down");
        sentMail.push(message);
      },
    };
    server = createApp(store, {
      videoInfo: fakeVideoInfo, searchPictures: fakeSearch, searchVideos: fakeVideos, fetchThumbnail: fakeThumbnail, askAi: fakeAskAi, realAi: false,
      mail: fakeMail, publicUrl: "https://example.test/joeschedule/",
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
    headers: { "Content-Type": "application/json", Cookie: ownerCookie },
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
  for (const path of ["", "build/app.js", "style.css", "view.html", "view.css", "build/view.js", "build/share.js", "share.css", "samples/soap.svg"]) {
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
  const response = await fetch(`${base}api/pictures`, { method: "POST", headers: { "Content-Type": type, Cookie: ownerCookie }, body: new Uint8Array(body) });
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

async function page(path: string) {
  const response = await fetch(base + path, { headers: { Cookie: ownerCookie } });
  return { status: response.status, html: await response.text(), headers: response.headers };
}

test("a shared link shows the list read-only, with its view definition", async () => {
  const { body: list } = await call("POST", "api/lists", {
    name: "Chores <b>today</b>",
    rows: [sampleRow, { text: "Feed the cat & dog" }, { text: "" }, { picture: "", video: "https://www.youtube.com/watch?v=acEaNz3n56I", text: "" }],
  });
  const views = await call("GET", "api/views");
  assert.deepEqual(views.body.map((def: { name: string }) => def.name), ["def.list", "def.np", "def.chores"]);

  for (const view of ["def.list", "def.np", "def.chores"]) {
    const made = await call("POST", `api/lists/${list.id}/shares`, { view });
    assert.equal(made.status, 201, view);
    assert.match(made.body.code, /^[2-9a-hjkmnp-zA-HJ-NP-Z]{8}$/);
    assert.equal(made.body.link, `s/${made.body.code}`);

    const shown = await page(made.body.link);
    assert.equal(shown.status, 200, view);
    assert.match(shown.headers.get("content-type") ?? "", /text\/html/);
    assert.equal(shown.headers.get("x-robots-tag"), "noindex");
    assert.match(shown.headers.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.match(shown.html, /<base href="\.\.\/">/);
    // Saved text never becomes markup.
    assert.match(shown.html, /<h1>Chores &lt;b&gt;today&lt;\/b&gt;<\/h1>/);
    assert.match(shown.html, /Feed the cat &amp; dog/);
    assert.equal((shown.html.match(/<li class="step/g) ?? []).length, 3, "the blank row is left out");
    // A video row with no picture gets the video's own picture and opens the video.
    assert.match(shown.html, /src="https:\/\/i\.ytimg\.com\/vi\/acEaNz3n56I\/hqdefault\.jpg"/);
    assert.match(shown.html, /href="https:\/\/www\.youtube\.com\/watch\?v=acEaNz3n56I" target="_blank" rel="noopener noreferrer"/);
    assert.equal(shown.html.includes('data-template="steps"'), view === "def.np", view);
    assert.equal(shown.html.includes('id="np-next"'), view === "def.np", view);
    assert.equal((shown.html.match(/type="checkbox"/g) ?? []).length, view === "def.chores" ? 3 : 0, view);
  }

  const { body: { code } } = await call("POST", `api/lists/${list.id}/shares`, {});
  assert.doesNotMatch((await page(`s/${code}`)).html, /checkbox|np-next/, "def.list is the default");

  // The link shows the list as it is now.
  await call("PUT", `api/lists/${list.id}`, { name: "Renamed", rows: [{ text: "Only row" }] });
  const edited = (await page(`s/${code}`)).html;
  assert.match(edited, /<h1>Renamed<\/h1>/);
  assert.match(edited, /Only row/);
});

test("shared links can be previewed, refused, turned off, and go when the list does", async () => {
  const { body: list } = await call("POST", "api/lists", { name: "Steps", rows: [{ text: "One" }] });
  const preview = await page(`v/${list.id}/def.np`);
  assert.equal(preview.status, 200);
  assert.match(preview.html, /<base href="\.\.\/\.\.\/">/);
  assert.match(preview.html, /data-template="steps"/);
  assert.match((await page(`v/${list.id}`)).html, /<base href="\.\.\/">/);
  for (const path of [`v/${list.id}/def.nope`, "v/0/def.list", "v/abc", "v/999999999/def.list", "s/zzzzzzzz", "s/short", "s/aaaaaaaa%3Cb%3E"]) {
    const missing = await page(path);
    assert.equal(missing.status, 404, path);
    assert.match(missing.html, /This link isn't working/, path);
  }

  assert.equal((await call("POST", `api/lists/${list.id}/shares`, { view: "def.nope" })).status, 400);
  assert.equal((await call("POST", `api/lists/${list.id}/shares`, { view: 7 })).status, 400);
  assert.equal((await call("POST", "api/lists/999999999/shares", { view: "def.list" })).status, 404);

  const { body: { code } } = await call("POST", `api/lists/${list.id}/shares`, { view: "def.list" });
  assert.equal((await call("DELETE", `api/shares/${code}`)).status, 204);
  assert.equal((await page(`s/${code}`)).status, 404, "turned off");
  assert.equal((await call("DELETE", "api/shares/zzzzzzzz")).status, 404);

  const { body: { code: other } } = await call("POST", `api/lists/${list.id}/shares`, { view: "def.list" });
  await call("DELETE", `api/lists/${list.id}`);
  assert.equal((await page(`s/${other}`)).status, 404, "deleted with its list");
  assert.equal((await fetch(`${base}s/${other}/manifest.webmanifest`)).status, 404, "no manifest either");
});

test("a row's words keep their line breaks, saved and shared", async () => {
  const { body: list } = await call("POST", "api/lists", { name: "Lines", rows: [{ text: "Wash hair\nthen rinse " }] });
  assert.equal((await call("GET", `api/lists/${list.id}`)).body.rows[0].text, "Wash hair\nthen rinse");
  const { body: { code } } = await call("POST", `api/lists/${list.id}/shares`, {});
  assert.match((await page(`s/${code}`)).html, /<p class="step-text">Wash hair\nthen rinse<\/p>/);
});

test("a shared link can go on a phone's home screen; a preview can't", async () => {
  const { body: list } = await call("POST", "api/lists", { name: "Morning routine at home", rows: [{ text: "Wake up" }] });
  const { body: { code } } = await call("POST", `api/lists/${list.id}/shares`, { view: "def.np" });
  const shared = (await page(`s/${code}`)).html;
  assert.match(shared, new RegExp(`<link rel="manifest" href="s/${code}/manifest.webmanifest">`));
  assert.match(shared, /apple-touch-icon/);
  assert.match(shared, /data-offline="yes"/);
  assert.match(shared, /id="install-tip"/);
  const preview = (await page(`v/${list.id}`)).html;
  assert.doesNotMatch(preview, /manifest|data-offline|install-tip/);

  // No sign-in needed, like the link itself.
  const response = await fetch(`${base}s/${code}/manifest.webmanifest`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^application\/manifest\+json/);
  const manifest = await response.json();
  assert.equal(manifest.name, "Morning routine at home");
  assert.equal(manifest.short_name, "Morning rou…");
  assert.equal(manifest.start_url, `../${code}`);
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some((icon: { sizes: string }) => icon.sizes === "512x512"));
  assert.equal((await fetch(`${base}s/zzzzzzzz/manifest.webmanifest`)).status, 404);

  for (const file of ["sw.js", "icons/star-192.png", "icons/star-512.png", "icons/star-180.png"]) {
    assert.equal((await fetch(base + file)).status, 200, file);
  }
});

test("a share code that's already taken is replaced by a fresh one", async () => {
  const store = createStore(pool);
  const { body: list } = await call("POST", "api/lists", { name: "Codes", rows: [] });
  const codes = ["aaaaaaaa", "aaaaaaaa", "bbbbbbbb"];
  assert.equal(await store.createShare(list.id, "def.list", ownerId, () => codes.shift()!), "aaaaaaaa");
  assert.equal(await store.createShare(list.id, "def.list", ownerId, () => codes.shift()!), "bbbbbbbb");
  assert.equal(await store.createShare("999999999", "def.list", ownerId, () => "cccccccc"), null);
});

test("a list's link can be sent to a contact through MailGateway", async () => {
  assert.deepEqual((await call("GET", "api/contacts")).body, { available: true, contacts: ["frank", "mom"] });
  const { body: list } = await call("POST", "api/lists", { name: "Shopping", rows: [{ text: "Milk" }] });

  const sent = await call("POST", `api/lists/${list.id}/send`, { view: "def.chores", to: "frank" });
  assert.equal(sent.status, 202);
  const message = sentMail.at(-1)!;
  assert.deepEqual(message, {
    id: `joeschedule-${sent.body.code}-frank`, to: "frank", subject: "Shopping", text: "Shopping",
    link: `https://example.test/joeschedule/s/${sent.body.code}`,
  });
  assert.match((await page(`s/${sent.body.code}`)).html, /type="checkbox"/, "the link uses the chosen view");

  for (const body of [{ to: "x@evil.example" }, { to: "" }, {}, { to: "frank", view: "def.nope" }]) {
    assert.equal((await call("POST", `api/lists/${list.id}/send`, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await call("POST", "api/lists/999999999/send", { to: "frank" })).status, 404);

  const before = sentMail.length;
  const failed = await call("POST", `api/lists/${list.id}/send`, { to: "down" });
  assert.equal(failed.status, 502);
  assert.equal(sentMail.length, before);
});

test("library sets are read-only categories, and importing one again replaces it", async () => {
  const store = createStore(pool);
  const row = { picture: "samples/soap.svg", video: "", text: "Soap" };
  const first = await store.replaceCategory({ name: "Bathroom", group: "Library", rows: [row] });
  const second = await store.replaceCategory({ name: "Bathroom", group: "Library", rows: [row, row] });
  assert.notEqual(first, second);
  assert.equal((await call("GET", `api/lists/${first}`)).status, 404);

  const { body: summaries } = await call("GET", "api/lists");
  const library = summaries.filter((item: { group: string }) => item.group === "Library");
  assert.deepEqual(library.map((item: { kind: string; rowCount: number }) => [item.kind, item.rowCount]), [["category", 2]]);
  // The sample Bathroom category is a different set and stays.
  assert.ok(summaries.some((item: { name: string; group: string }) => item.name === "Bathroom" && item.group === ""));

  const edit = await call("PUT", `api/lists/${second}`, { name: "Mine now", rows: [] });
  assert.equal(edit.status, 409);
});

// Users and signing in

const cookieFrom = (response: Response) => (response.headers.get("set-cookie") ?? "").split(";")[0];

async function post(path: string, body: unknown, cookie = "") {
  return fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
}

// Adds a user as the owner, uses their setup link, and returns their cookie.
async function newUser(name: string, email: string) {
  const added = await call("POST", "api/admin/users", { name, email, paidUntil: "2027-12-05" });
  assert.equal(added.status, 201);
  const token = new URL(added.body.link).searchParams.get("invite")!;
  const set = await post("api/set-password", { token, password: "a good password" });
  assert.equal(set.status, 204);
  return { id: added.body.id as string, cookie: cookieFrom(set), token };
}

test("without signing in, only shared links, pictures and the sign-in page work", async () => {
  assert.equal((await call("GET", "api/lists", undefined, "")).status, 401);
  assert.equal((await call("GET", "api/me", undefined, "")).status, 401);
  assert.equal((await call("GET", "api/admin/users", undefined, "")).status, 401);
  assert.equal((await call("GET", "api/lists", undefined, "joeschedule_session=made-up")).status, 401);
  assert.equal((await fetch(`${base}v/1`)).status, 401);
  for (const path of ["login.html", "build/login.js", "admin.html", "build/admin.js", "account.css"]) {
    assert.equal((await fetch(base + path)).status, 200, path);
  }
  const { body: list } = await call("POST", "api/lists", { name: "Public", rows: [] });
  const { body: share } = await call("POST", `api/lists/${list.id}/shares`, {});
  assert.equal((await fetch(base + share.link)).status, 200);
});

test("the owner adds a user, who sets a password with their link and gets their own lists", async () => {
  const pat = await newUser("Pat Smith", "Pat@Example.test");
  assert.deepEqual((await call("GET", "api/me", undefined, pat.cookie)).body,
    { name: "Pat Smith", email: "Pat@Example.test", admin: false, initials: "PS" });

  // The link works once.
  assert.equal((await post("api/set-password", { token: pat.token, password: "another password" })).status, 404);
  assert.equal((await call("GET", `api/invite?token=${pat.token}`)).status, 404);

  // Pat starts with copies of the sample lists, and sees the categories, but none of the owner's lists.
  const { body: patLists } = await call("GET", "api/lists", undefined, pat.cookie);
  const { body: ownerLists } = await call("GET", "api/lists");
  const own = (lists: { kind: string; id: string }[]) => lists.filter((item) => item.kind === "list").map((item) => item.id);
  assert.equal(own(patLists).length, SAMPLE_LISTS.length);
  assert.ok(own(patLists).every((id: string) => !own(ownerLists).includes(id)));
  assert.equal(patLists.filter((item: { kind: string }) => item.kind === "category").length,
    ownerLists.filter((item: { kind: string }) => item.kind === "category").length);

  // The owner's lists are out of Pat's reach, and the other way round.
  const ownerList = own(ownerLists)[0];
  assert.equal((await call("GET", `api/lists/${ownerList}`, undefined, pat.cookie)).status, 404);
  assert.equal((await call("PUT", `api/lists/${ownerList}`, { name: "Mine", rows: [] }, pat.cookie)).status, 404);
  assert.equal((await call("DELETE", `api/lists/${ownerList}`, undefined, pat.cookie)).status, 404);
  assert.equal((await call("POST", `api/lists/${ownerList}/shares`, {}, pat.cookie)).status, 404);
  assert.equal((await call("POST", `api/lists/${ownerList}/send`, { to: "mom" }, pat.cookie)).status, 404);
  assert.equal((await fetch(`${base}v/${ownerList}`, { headers: { Cookie: pat.cookie } })).status, 404);
  assert.equal((await call("GET", `api/lists/${own(patLists)[0]}`)).status, 404);
  const { body: share } = await call("POST", `api/lists/${ownerList}/shares`, {});
  assert.equal((await call("DELETE", `api/shares/${share.code}`, undefined, pat.cookie)).status, 404);

  // Pat's own lists work as usual.
  const made = await call("POST", "api/lists", { name: "Pat's list", rows: [] }, pat.cookie);
  assert.equal(made.status, 201);
  assert.equal((await call("GET", `api/lists/${made.body.id}`, undefined, pat.cookie)).body.name, "Pat's list");

  // Only the owner adds users.
  assert.equal((await call("GET", "api/admin/users", undefined, pat.cookie)).status, 403);
  assert.equal((await call("POST", "api/admin/users", { name: "X", email: "x@example.test" }, pat.cookie)).status, 403);

  const { body: users } = await call("GET", "api/admin/users");
  const listed = users.find((user: { id: string }) => user.id === pat.id);
  assert.deepEqual({ ...listed, createdAt: "" }, {
    id: pat.id, name: "Pat Smith", email: "Pat@Example.test", admin: false, paidUntil: "2027-12-05",
    hasPassword: true, listCount: SAMPLE_LISTS.length + 1, createdAt: "",
  });
});

test("adding a user checks the name, email and date, and an email can't be used twice", async () => {
  const bad = [
    { name: "", email: "a@example.test" },
    { name: "A", email: "not an email" },
    { name: "A", email: "a@example.test", paidUntil: "next year" },
  ];
  for (const body of bad) assert.equal((await call("POST", "api/admin/users", body)).status, 400, JSON.stringify(body));
  assert.equal((await call("POST", "api/admin/users", { name: "Sam", email: "sam@example.test" })).status, 201);
  assert.equal((await call("POST", "api/admin/users", { name: "Sam again", email: "SAM@example.test" })).status, 409);
});

test("setup links: who they're for, short passwords, and a new link replacing the old one", async () => {
  const added = await call("POST", "api/admin/users", { name: "Lee", email: "lee@example.test" });
  const first = new URL(added.body.link).searchParams.get("invite")!;
  assert.equal(new URL(added.body.link).origin + new URL(added.body.link).pathname, "https://example.test/joeschedule/login.html");
  assert.deepEqual((await call("GET", `api/invite?token=${first}`, undefined, "")).body, { name: "Lee", email: "lee@example.test" });
  assert.equal((await post("api/set-password", { token: first, password: "short" })).status, 400);

  const again = await call("POST", `api/admin/users/${added.body.id}/invite`);
  const second = new URL(again.body.link).searchParams.get("invite")!;
  assert.equal((await post("api/set-password", { token: first, password: "a good password" })).status, 404);
  assert.equal((await post("api/set-password", { token: second, password: "a good password" })).status, 204);
  assert.equal((await call("POST", "api/admin/users/99999999/invite")).status, 404);
});

test("signing in and out", async () => {
  const kim = await newUser("Kim", "kim@example.test");
  assert.equal((await post("api/login", { email: "kim@example.test", password: "wrong password" })).status, 401);
  assert.equal((await post("api/login", { email: "nobody@example.test", password: "a good password" })).status, 401);
  // A user who hasn't used their setup link yet can't sign in.
  await call("POST", "api/admin/users", { name: "New", email: "new@example.test" });
  assert.equal((await post("api/login", { email: "new@example.test", password: "" })).status, 401);

  const login = await post("api/login", { email: " KIM@example.test ", password: "a good password" });
  assert.equal(login.status, 204);
  assert.match(login.headers.get("set-cookie") ?? "",
    /^joeschedule_session=[\w-]{43}; Path=\/joeschedule\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$/);
  const cookie = cookieFrom(login);
  assert.equal((await call("GET", "api/me", undefined, cookie)).status, 200);

  const out = await post("api/logout", {}, cookie);
  assert.equal(out.status, 204);
  assert.match(out.headers.get("set-cookie") ?? "", /^joeschedule_session=; .*Max-Age=0$/);
  assert.equal((await call("GET", "api/me", undefined, cookie)).status, 401);
  // Signing out of one browser leaves the others signed in.
  assert.equal((await call("GET", "api/me", undefined, kim.cookie)).status, 200);
});

test("after 5 wrong passwords, an email has to wait", async () => {
  await newUser("Max", "max@example.test");
  for (let i = 0; i < 5; i++) {
    assert.equal((await post("api/login", { email: "max@example.test", password: `wrong ${i}` })).status, 401);
  }
  assert.equal((await post("api/login", { email: "max@example.test", password: "a good password" })).status, 429);
});

test("the owner can change when a subscription runs out", async () => {
  const { id } = await newUser("Ann", "ann@example.test");
  assert.equal((await call("PUT", `api/admin/users/${id}/paid-until`, { paidUntil: "2028-12-05" })).status, 204);
  assert.equal((await call("PUT", `api/admin/users/${id}/paid-until`, { paidUntil: "soon" })).status, 400);
  assert.equal((await call("PUT", "api/admin/users/99999999/paid-until", { paidUntil: null })).status, 404);
  const { body: users } = await call("GET", "api/admin/users");
  assert.equal(users.find((user: { id: string }) => user.id === id).paidUntil, "2028-12-05");
});

test("the owner can remove a user, but not themselves", async () => {
  const { id } = await newUser("Gone", "gone@example.test");
  assert.equal((await call("DELETE", `api/admin/users/${id}`)).status, 204);
  assert.equal((await call("DELETE", `api/admin/users/${id}`)).status, 404);
  assert.equal((await call("DELETE", "api/admin/users/abc")).status, 404);
  const { body: users } = await call("GET", "api/admin/users");
  assert.ok(!users.some((user: { id: string }) => user.id === id));
  const { body: lists } = await call("GET", "api/lists");
  assert.ok(lists.length > 0, "the owner's lists stay");
  const self = await call("DELETE", `api/admin/users/${ownerId}`);
  assert.equal(self.status, 409);
  assert.equal(self.body.error, "The owner can't be removed");
});
