import { createClient, type Client, type InArgs } from "@libsql/client";
import { readFileSync } from "node:fs";
import path from "node:path";

let client: Client | null = null;
let migrated: Promise<void> | null = null;

export function db(): Client {
  if (!client) client = createClient({ url: process.env.DATABASE_URL || "file:./ownd.db" });
  return client;
}

/** Apply schema.sql (idempotent). */
export function migrate(c: Client = db()): Promise<void> {
  if (!migrated) {
    const file = path.join(process.cwd(), "src/db/schema.sql");
    const sql = readFileSync(file, "utf8");
    migrated = c.executeMultiple(sql);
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
