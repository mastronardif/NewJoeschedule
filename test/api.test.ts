// Runs the real app against a throwaway database, so development data is safe.
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import { createApp } from "../src/app.ts";
import { createPool, createStore } from "../src/store.ts";
import { SAMPLE_CATEGORIES, SAMPLE_LISTS } from "../src/sample-data.ts";

const TEST_DB = "joeschedule_test";

let pool: Pool;
let server: Server;
let base: string;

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

async function resetTestDatabase() {
  const admin = createPool(process.env.DB_NAME);
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();
}

before(async () => {
  await resetTestDatabase();
  pool = createPool(TEST_DB);
  const store = createStore(pool);
  await store.migrate();
  await store.seedIfEmpty();
  await store.seedIfEmpty();
  await new Promise<void>((resolve) => {
    server = createApp(store).listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

const sampleRow = { media: "samples/soap.svg", text: "Wash", label: "7:00pm" };

test("the sample data loads once", async () => {
  const { body } = await call("GET", "api/lists");
  assert.equal(body.length, SAMPLE_CATEGORIES.length + SAMPLE_LISTS.length);
});

test("a saved list comes back the same, in order", async () => {
  const rows = [sampleRow, { media: "", text: "Text only", label: "" }, { media: "https://example.com/v", text: "", label: "" }];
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
  const bad = await call("PUT", `api/lists/${id}`, { name: "Keep", rows: [{ media: "javascript:alert(1)" }] });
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
    { name: "x", rows: [{ media: "javascript:alert(1)" }] },
    { name: "x", rows: [{ media: "samples/../../etc/passwd" }] },
    { name: "x", rows: [{ text: 5 }] },
    { name: "x", rows: [{ label: "x".repeat(41) }] },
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
  for (const path of ["", "build/app.js", "style.css", "samples/soap.svg"]) {
    assert.equal((await fetch(base + path)).status, 200, path);
  }
});
