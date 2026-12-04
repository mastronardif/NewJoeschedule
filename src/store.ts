// All database access goes through here.
import { createHash, randomInt } from "node:crypto";
import pg from "pg";
import type { List, ListInput, ListKind, ListSummary, Row } from "../shared/types.ts";
import { SAMPLE_CATEGORIES, SAMPLE_LISTS } from "./sample-data.ts";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS lists (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind text NOT NULL DEFAULT 'list' CHECK (kind IN ('list', 'category')),
    group_name text NOT NULL DEFAULT '',
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS list_rows (
    list_id bigint NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
    position integer NOT NULL,
    picture text NOT NULL DEFAULT '',
    video text NOT NULL DEFAULT '',
    text text NOT NULL DEFAULT '',
    PRIMARY KEY (list_id, position)
  );

  -- Databases made before rows had videos: rename media to picture, then add video.
  DO $$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'list_rows' AND column_name = 'media'
    ) THEN
      ALTER TABLE list_rows RENAME COLUMN media TO picture;
    END IF;
  END $$;
  ALTER TABLE list_rows ADD COLUMN IF NOT EXISTS video text NOT NULL DEFAULT '';
  -- Rows had a short label, such as a time, until it was dropped as unused.
  ALTER TABLE list_rows DROP COLUMN IF EXISTS label;

  -- Pasted and uploaded pictures. Rows point at them as pictures/<id>, the same way as a link.
  -- The fingerprint lets the same picture be saved once, however often it's pasted.
  CREATE TABLE IF NOT EXISTS pictures (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sha256 text NOT NULL UNIQUE,
    content_type text NOT NULL,
    data bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  -- Read-only links: /s/<code> shows a list with one of the view definitions in shared/views.ts.
  -- The list is shown as it is now, so edits show up. Turning a share off stops its link.
  CREATE TABLE IF NOT EXISTS shares (
    code text PRIMARY KEY,
    list_id bigint NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
    view text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
  );
`;

const CODE_LETTERS = "23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";

export function newShareCode() {
  return Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
}

export class CategoryReadOnlyError extends Error {}

export type Store = ReturnType<typeof createStore>;

export function createPool(database = process.env.DB_NAME) {
  return new pg.Pool({
    host: process.env.DB_HOST,
    database,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });
}

export function createStore(pool: pg.Pool) {
  async function inTransaction<T>(work: (client: pg.PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async function insertRows(client: pg.PoolClient, listId: string, rows: Row[]) {
    for (const [position, { picture, video, text }] of rows.entries()) {
      await client.query(
        `INSERT INTO list_rows (list_id, position, picture, video, text) VALUES ($1, $2, $3, $4, $5)`,
        [listId, position, picture, video, text],
      );
    }
  }

  async function insertList(client: pg.PoolClient, kind: ListKind, { name, group, rows }: ListInput) {
    const { rows: [{ id }] } = await client.query<{ id: string }>(
      "INSERT INTO lists (kind, name, group_name) VALUES ($1, $2, $3) RETURNING id",
      [kind, name, group],
    );
    await insertRows(client, id, rows);
    return id;
  }

  async function getList(id: string): Promise<List | null> {
    const { rows: [list] } = await pool.query<Omit<List, "rows">>(
      `SELECT id, kind, name, group_name AS "group" FROM lists WHERE id = $1`,
      [id],
    );
    if (!list) return null;
    const { rows } = await pool.query<Row>(
      "SELECT picture, video, text FROM list_rows WHERE list_id = $1 ORDER BY position",
      [id],
    );
    return { ...list, rows };
  }

  async function kindOf(client: pg.PoolClient, id: string) {
    const { rows: [list] } = await client.query<{ kind: ListKind }>(
      "SELECT kind FROM lists WHERE id = $1 FOR UPDATE",
      [id],
    );
    if (list?.kind === "category") throw new CategoryReadOnlyError();
    return list?.kind ?? null;
  }

  return {
    async migrate() {
      await pool.query(SCHEMA);
    },

    async seedIfEmpty() {
      await inTransaction(async (client) => {
        const { rows: [{ count }] } = await client.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM lists",
        );
        if (count > 0) return;
        for (const category of SAMPLE_CATEGORIES) await insertList(client, "category", category);
        for (const list of SAMPLE_LISTS) await insertList(client, "list", list);
      });
    },

    async allLists() {
      const { rows } = await pool.query<ListSummary>(
        `SELECT l.id, l.kind, l.name, l.group_name AS "group", count(r.position)::int AS "rowCount"
         FROM lists l LEFT JOIN list_rows r ON r.list_id = l.id
         GROUP BY l.id
         ORDER BY l.kind DESC, lower(l.group_name), lower(l.name), l.id`,
      );
      return rows;
    },

    getList,

    // Puts in a read-only category, replacing one with the same name and group, so the
    // library can be imported again without making copies. Returns the new id.
    async replaceCategory(category: ListInput) {
      return inTransaction(async (client) => {
        await client.query(
          "DELETE FROM lists WHERE kind = 'category' AND name = $1 AND group_name = $2",
          [category.name, category.group],
        );
        return insertList(client, "category", category);
      });
    },

    async createList(list: ListInput) {
      const id = await inTransaction((client) => insertList(client, "list", list));
      return getList(id);
    },

    async updateList(id: string, { name, group, rows }: ListInput) {
      const found = await inTransaction(async (client) => {
        if (!(await kindOf(client, id))) return false;
        await client.query(
          "UPDATE lists SET name = $2, group_name = $3, updated_at = now() WHERE id = $1",
          [id, name, group],
        );
        await client.query("DELETE FROM list_rows WHERE list_id = $1", [id]);
        await insertRows(client, id, rows);
        return true;
      });
      return found ? getList(id) : null;
    },

    // Returns the picture's id. Saving the same picture again returns the id it already has.
    async savePicture(data: Buffer, contentType: string) {
      const sha256 = createHash("sha256").update(data).digest("hex");
      const { rows: [{ id }] } = await pool.query<{ id: string }>(
        `INSERT INTO pictures (sha256, content_type, data) VALUES ($1, $2, $3)
         ON CONFLICT (sha256) DO UPDATE SET sha256 = EXCLUDED.sha256
         RETURNING id`,
        [sha256, contentType, data],
      );
      return id;
    },

    async getPicture(id: string) {
      const { rows: [picture] } = await pool.query<{ contentType: string; data: Buffer }>(
        `SELECT content_type AS "contentType", data FROM pictures WHERE id = $1`,
        [id],
      );
      return picture ?? null;
    },

    // Returns the new code, or null if there's no such list.
    async createShare(listId: string, view: string, makeCode = newShareCode) {
      for (let tries = 0; tries < 5; tries++) {
        const { rows: [made] } = await pool.query<{ code: string }>(
          `INSERT INTO shares (code, list_id, view) SELECT $1, id, $3 FROM lists WHERE id = $2
           ON CONFLICT (code) DO NOTHING RETURNING code`,
          [makeCode(), listId, view],
        );
        if (made) return made.code;
        const { rowCount } = await pool.query("SELECT 1 FROM lists WHERE id = $1", [listId]);
        if (!rowCount) return null;
      }
      throw new Error("Couldn't make an unused share code");
    },

    async getShare(code: string) {
      const { rows: [share] } = await pool.query<{ listId: string; view: string }>(
        `SELECT list_id AS "listId", view FROM shares WHERE code = $1 AND active`,
        [code],
      );
      return share ?? null;
    },

    async turnOffShare(code: string) {
      const { rowCount } = await pool.query("UPDATE shares SET active = false WHERE code = $1", [code]);
      return rowCount === 1;
    },

    async deleteList(id: string) {
      return inTransaction(async (client) => {
        if (!(await kindOf(client, id))) return false;
        await client.query("DELETE FROM lists WHERE id = $1", [id]);
        return true;
      });
    },
  };
}
