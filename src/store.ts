// All database access goes through here.
import { createHash, randomInt } from "node:crypto";
import pg from "pg";
import type { List, ListInput, ListKind, ListSummary, Row, UserSummary } from "../shared/types.ts";
import { INVITE_DAYS, newToken, SESSION_DAYS, tokenHash } from "./auth.ts";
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

  -- People who can sign in. The owner adds each one and sends them a setup link, where they
  -- pick a password. Only hashes of passwords and links are kept.
  CREATE TABLE IF NOT EXISTS users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL,
    name text NOT NULL,
    password_hash text,
    admin boolean NOT NULL DEFAULT false,
    paid_until date,
    invite_hash text UNIQUE,
    invite_expires timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (lower(email));

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );

  -- Each list belongs to one user. Categories have no owner and everyone sees them. Lists made
  -- before login have no owner until the first admin is added, who gets them.
  ALTER TABLE lists ADD COLUMN IF NOT EXISTS owner_id bigint REFERENCES users (id) ON DELETE CASCADE;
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

  async function insertList(client: pg.PoolClient, kind: ListKind, { name, group, rows }: ListInput, ownerId: string | null = null) {
    const { rows: [{ id }] } = await client.query<{ id: string }>(
      "INSERT INTO lists (kind, name, group_name, owner_id) VALUES ($1, $2, $3, $4) RETURNING id",
      [kind, name, group, ownerId],
    );
    await insertRows(client, id, rows);
    return id;
  }

  // A list as `userId` may see it: their own, or a category. With no user, any list, for
  // shared links, whose code is the permission.
  async function getList(id: string, userId?: string): Promise<List | null> {
    const { rows: [list] } = await pool.query<Omit<List, "rows">>(
      `SELECT id, kind, name, group_name AS "group" FROM lists
       WHERE id = $1 AND ($2::bigint IS NULL OR owner_id = $2 OR kind = 'category')`,
      [id, userId ?? null],
    );
    if (!list) return null;
    const { rows } = await pool.query<Row>(
      "SELECT picture, video, text FROM list_rows WHERE list_id = $1 ORDER BY position",
      [id],
    );
    return { ...list, rows };
  }

  // The list's kind if `userId` may change it, or null if it isn't theirs. Categories can't change.
  async function kindOf(client: pg.PoolClient, id: string, userId: string) {
    const { rows: [list] } = await client.query<{ kind: ListKind; owner: string | null }>(
      `SELECT kind, owner_id AS owner FROM lists WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (list?.kind === "category") throw new CategoryReadOnlyError();
    return list && list.owner === userId ? list.kind : null;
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

    async allLists(userId: string) {
      const { rows } = await pool.query<ListSummary>(
        `SELECT l.id, l.kind, l.name, l.group_name AS "group", count(r.position)::int AS "rowCount"
         FROM lists l LEFT JOIN list_rows r ON r.list_id = l.id
         WHERE l.owner_id = $1 OR l.kind = 'category'
         GROUP BY l.id
         ORDER BY l.kind DESC, lower(l.group_name), lower(l.name), l.id`,
        [userId],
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

    async createList(list: ListInput, userId: string) {
      const id = await inTransaction((client) => insertList(client, "list", list, userId));
      return getList(id, userId);
    },

    async updateList(id: string, { name, group, rows }: ListInput, userId: string) {
      const found = await inTransaction(async (client) => {
        if (!(await kindOf(client, id, userId))) return false;
        await client.query(
          "UPDATE lists SET name = $2, group_name = $3, updated_at = now() WHERE id = $1",
          [id, name, group],
        );
        await client.query("DELETE FROM list_rows WHERE list_id = $1", [id]);
        await insertRows(client, id, rows);
        return true;
      });
      return found ? getList(id, userId) : null;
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

    // Returns the new code, or null if there's no such list of the user's, or category.
    async createShare(listId: string, view: string, userId: string, makeCode = newShareCode) {
      for (let tries = 0; tries < 5; tries++) {
        const { rows: [made] } = await pool.query<{ code: string }>(
          `INSERT INTO shares (code, list_id, view)
           SELECT $1, id, $3 FROM lists WHERE id = $2 AND (owner_id = $4 OR kind = 'category')
           ON CONFLICT (code) DO NOTHING RETURNING code`,
          [makeCode(), listId, view, userId],
        );
        if (made) return made.code;
        const { rowCount } = await pool.query(
          "SELECT 1 FROM lists WHERE id = $1 AND (owner_id = $2 OR kind = 'category')",
          [listId, userId],
        );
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

    // Only the list's owner can turn its links off.
    async turnOffShare(code: string, userId: string) {
      const { rowCount } = await pool.query(
        `UPDATE shares s SET active = false FROM lists l
         WHERE s.code = $1 AND l.id = s.list_id AND (l.owner_id = $2 OR l.kind = 'category')`,
        [code, userId],
      );
      return rowCount === 1;
    },

    async deleteList(id: string, userId: string) {
      return inTransaction(async (client) => {
        if (!(await kindOf(client, id, userId))) return false;
        await client.query("DELETE FROM lists WHERE id = $1", [id]);
        return true;
      });
    },

    // Users

    // Adds a user with a setup link and returns the link's token. A new admin is given the lists
    // made before login; anyone else starts with copies of the sample lists.
    async addUser({ name, email, admin = false, paidUntil = null }: NewUser) {
      const token = newToken();
      const id = await inTransaction(async (client) => {
        const { rowCount } = await client.query("SELECT 1 FROM users WHERE lower(email) = lower($1)", [email]);
        if (rowCount) throw new UserExistsError();
        const { rows: [{ id }] } = await client.query<{ id: string }>(
          `INSERT INTO users (name, email, admin, paid_until, invite_hash, invite_expires)
           VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6)) RETURNING id`,
          [name, email, admin, paidUntil, tokenHash(token), INVITE_DAYS],
        );
        if (admin) {
          await client.query("UPDATE lists SET owner_id = $1 WHERE owner_id IS NULL AND kind = 'list'", [id]);
        } else {
          for (const list of SAMPLE_LISTS) await insertList(client, "list", list, id);
        }
        return id;
      });
      return { id, token };
    },

    // A fresh setup link, for a lost link or a forgotten password. The old link stops working.
    async newInvite(userId: string) {
      const token = newToken();
      const { rowCount } = await pool.query(
        `UPDATE users SET invite_hash = $2, invite_expires = now() + make_interval(days => $3) WHERE id = $1`,
        [userId, tokenHash(token), INVITE_DAYS],
      );
      return rowCount === 1 ? token : null;
    },

    // Who a setup link is for, if it's still good.
    async inviteUser(token: string) {
      const { rows: [user] } = await pool.query<{ id: string; name: string; email: string }>(
        `SELECT id, name, email FROM users WHERE invite_hash = $1 AND invite_expires > now()`,
        [tokenHash(token)],
      );
      return user ?? null;
    },

    // Sets the password from a setup link, which then stops working. Returns the user's id.
    async usePasswordInvite(token: string, passwordHash: string) {
      const { rows: [user] } = await pool.query<{ id: string }>(
        `UPDATE users SET password_hash = $2, invite_hash = NULL, invite_expires = NULL
         WHERE invite_hash = $1 AND invite_expires > now() RETURNING id`,
        [tokenHash(token), passwordHash],
      );
      return user?.id ?? null;
    },

    async userForLogin(email: string) {
      const { rows: [user] } = await pool.query<{ id: string; passwordHash: string | null }>(
        `SELECT id, password_hash AS "passwordHash" FROM users WHERE lower(email) = lower($1)`,
        [email],
      );
      return user ?? null;
    },

    // Returns the session's token, for the cookie.
    async createSession(userId: string) {
      const token = newToken();
      await pool.query("DELETE FROM sessions WHERE expires_at < now()");
      await pool.query(
        `INSERT INTO sessions (token_hash, user_id, expires_at)
         VALUES ($1, $2, now() + make_interval(days => $3))`,
        [tokenHash(token), userId, SESSION_DAYS],
      );
      return token;
    },

    async sessionUser(token: string) {
      const { rows: [user] } = await pool.query<SessionUser>(
        `SELECT u.id, u.name, u.email, u.admin FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [tokenHash(token)],
      );
      return user ?? null;
    },

    async deleteSession(token: string) {
      await pool.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash(token)]);
    },

    async allUsers() {
      const { rows } = await pool.query<UserSummary>(
        `SELECT u.id, u.name, u.email, u.admin, to_char(u.paid_until, 'YYYY-MM-DD') AS "paidUntil",
           u.password_hash IS NOT NULL AS "hasPassword",
           (SELECT count(*)::int FROM lists l WHERE l.owner_id = u.id) AS "listCount",
           to_char(u.created_at, 'YYYY-MM-DD') AS "createdAt"
         FROM users u ORDER BY lower(u.name), u.id`,
      );
      return rows;
    },

    // Sets when a user's subscription runs out, such as a year on when they renew.
    async setPaidUntil(userId: string, paidUntil: string | null) {
      const { rowCount } = await pool.query("UPDATE users SET paid_until = $2 WHERE id = $1", [userId, paidUntil]);
      return rowCount === 1;
    },

    // Removes a user, with their lists, shares and sign-ins. Admins can't be removed, so the
    // owner can't lock themselves out. Returns false when there's no such user.
    async deleteUser(userId: string) {
      const { rows } = await pool.query<{ admin: boolean }>("SELECT admin FROM users WHERE id = $1", [userId]);
      if (!rows[0]) return false;
      if (rows[0].admin) throw new AdminRemoveError("The owner can't be removed");
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
      return true;
    },
  };
}

export class AdminRemoveError extends Error {}

export class UserExistsError extends Error {}

export type NewUser = { name: string; email: string; admin?: boolean; paidUntil?: string | null };
export type SessionUser = { id: string; name: string; email: string; admin: boolean };
