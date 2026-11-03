import express from "express";
import type { ErrorRequestHandler } from "express";
import type { ListInput, Row } from "../shared/types.ts";
import { CategoryReadOnlyError } from "./store.ts";
import type { Store } from "./store.ts";

const MAX_ROWS = 500;
const MAX_NAME = 200;
const MAX_TEXT = 2000;
const MAX_LABEL = 40;

// Sample pictures, or a full web link. Blocks javascript: links and paths out of samples/.
const MEDIA_PATTERN = /^(samples\/[a-z0-9-]+\.svg|https?:\/\/\S+)?$/i;

class BadRequest extends Error {}

function cleanString(value: unknown, field: string, max: number) {
  if (value === undefined) return "";
  if (typeof value !== "string") throw new BadRequest(`${field} must be text`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new BadRequest(`${field} is longer than ${max} characters`);
  return trimmed;
}

function parseRow(raw: unknown): Row {
  const row = (raw ?? {}) as Partial<Record<keyof Row, unknown>>;
  const media = cleanString(row.media, "media", MAX_TEXT);
  if (!MEDIA_PATTERN.test(media)) throw new BadRequest("media must be a sample picture or a web link");
  return {
    media,
    text: cleanString(row.text, "text", MAX_TEXT),
    label: cleanString(row.label, "label", MAX_LABEL),
  };
}

function parseList(raw: unknown): ListInput {
  const body = (raw ?? {}) as Partial<Record<keyof ListInput, unknown>>;
  const name = cleanString(body.name, "name", MAX_NAME);
  if (!name) throw new BadRequest("name is required");
  const group = cleanString(body.group, "group", MAX_NAME);

  const rows = body.rows ?? [];
  if (!Array.isArray(rows)) throw new BadRequest("rows must be a list");
  if (rows.length > MAX_ROWS) throw new BadRequest(`a list can have at most ${MAX_ROWS} rows`);

  return { name, group, rows: rows.map(parseRow) };
}

const handleErrors: ErrorRequestHandler = (err, req, res, next) => {
  if (err instanceof BadRequest) {
    res.status(400).json({ error: err.message });
  } else if (err instanceof CategoryReadOnlyError) {
    res.status(409).json({ error: "Categories can't be changed" });
  } else if (err.status >= 400 && err.status < 500) {
    // Errors from express.json, such as bad JSON or a body that's too large.
    res.status(err.status).json({ error: "Bad request" });
  } else {
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  }
};

export function createApp(store: Store) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Ids are bigints, so anything else simply isn't found instead of being a database error.
  app.param("id", (req, res, next, id) => {
    if (/^[1-9]\d{0,17}$/.test(id)) next();
    else res.status(404).json({ error: "List not found" });
  });

  app.get("/api/lists", async (req, res) => {
    res.json(await store.allLists());
  });

  app.get("/api/lists/:id", async (req, res) => {
    const list = await store.getList(req.params.id);
    if (list) res.json(list);
    else res.status(404).json({ error: "List not found" });
  });

  app.post("/api/lists", async (req, res) => {
    res.status(201).json(await store.createList(parseList(req.body)));
  });

  app.put("/api/lists/:id", async (req, res) => {
    const list = await store.updateList(req.params.id, parseList(req.body));
    if (list) res.json(list);
    else res.status(404).json({ error: "List not found" });
  });

  app.delete("/api/lists/:id", async (req, res) => {
    if (await store.deleteList(req.params.id)) res.status(204).end();
    else res.status(404).json({ error: "List not found" });
  });

  app.use("/api", (req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use(express.static(new URL("../public/", import.meta.url).pathname));

  app.use(handleErrors);

  return app;
}
