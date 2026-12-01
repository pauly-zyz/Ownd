import { createClient, type Client, type InArgs } from "@libsql/client";
import { SCHEMA_SQL } from "./schema";

let client: Client | null = null;
let migrated: Promise<void> | null = null;

/**
 * Resolve the libsql connection. Accepts the Turso Vercel Marketplace integration's variables
 * (TURSO_DATABASE_URL / TURSO_AUTH_TOKEN) or DATABASE_URL / DATABASE_AUTH_TOKEN. A non-libsql
 * DATABASE_URL (e.g. postgres:// from another integration) is ignored.
 */
export function dbConfig(env: Record<string, string | undefined> = process.env): { url: string; authToken?: string } {
  const libsql = (u?: string) => !!u && /^(libsql|https?|wss?|file):/i.test(u);
  if (libsql(env.TURSO_DATABASE_URL)) return { url: env.TURSO_DATABASE_URL!, authToken: env.TURSO_AUTH_TOKEN || env.DATABASE_AUTH_TOKEN || undefined };
  if (libsql(env.DATABASE_URL)) return { url: env.DATABASE_URL!, authToken: env.DATABASE_AUTH_TOKEN || env.TURSO_AUTH_TOKEN || undefined };
  return { url: env.VERCEL ? "file:/tmp/ownd.db" : "file:./ownd.db" };
}

export function db(): Client {
  if (!client) {
    // On Vercel the filesystem is read-only except /tmp (ephemeral). Use a remote libsql/Turso
    // DATABASE_URL (+ DATABASE_AUTH_TOKEN) for persistence; /tmp is a demo-only fallback.
    client = createClient(dbConfig());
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
