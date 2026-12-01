import { createClient, type Client, type InArgs } from "@libsql/client";
import { SCHEMA_SQL } from "./schema";

let client: Client | null = null;
let migrated: Promise<void> | null = null;

export function db(): Client {
  if (!client) {
    // On Vercel the filesystem is read-only except /tmp (ephemeral). Use a remote libsql/Turso
    // DATABASE_URL (+ DATABASE_AUTH_TOKEN) for persistence; /tmp is a demo-only fallback.
    const url = process.env.DATABASE_URL || (process.env.VERCEL ? "file:/tmp/ownd.db" : "file:./ownd.db");
    client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN || undefined });
  }
  return client;
}

/** Apply schema.sql (idempotent). */
export function migrate(c: Client = db()): Promise<void> {
  if (!migrated) {
    migrated = c.executeMultiple(SCHEMA_SQL).catch((e) => {
      migrated = null;
      throw e;
    });
  }
  return migrated;
}

export async function q<T = Record<string, unknown>>(sql: string, args: InArgs = []): Promise<T[]> {
  await migrate();
  const r = await db().execute({ sql, args });
  return r.rows as unknown as T[];
}

export async function exec(sql: string, args: InArgs = []): Promise<number> {
  await migrate();
  const r = await db().execute({ sql, args });
  return r.rowsAffected;
}

/** For tests: use an isolated database. */
export function setDbForTests(c: Client) {
  client = c;
  migrated = null;
}
