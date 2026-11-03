// All database access goes through here.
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
    media text NOT NULL DEFAULT '',
    text text NOT NULL DEFAULT '',
    label text NOT NULL DEFAULT '',
    PRIMARY KEY (list_id, position)
  );
`;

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
    for (const [position, { media, text, label }] of rows.entries()) {
      await client.query(
        "INSERT INTO list_rows (list_id, position, media, text, label) VALUES ($1, $2, $3, $4, $5)",
        [listId, position, media, text, label],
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
      "SELECT media, text, label FROM list_rows WHERE list_id = $1 ORDER BY position",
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

    async deleteList(id: string) {
      return inTransaction(async (client) => {
        if (!(await kindOf(client, id))) return false;
        await client.query("DELETE FROM lists WHERE id = $1", [id]);
        return true;
      });
    },
  };
}
