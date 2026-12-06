import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import path from "path";
import fs from "fs";
import * as schema from "./schema";

// Turso when TURSO_DATABASE_URL is set, the local SQLite file otherwise. One
// driver for both, so local behaviour matches production.
export function connectionConfig() {
  if (process.env.TURSO_DATABASE_URL) {
    return { url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN };
  }
  const file = process.env.ALPHALAB_DB_FILE ?? path.join(process.cwd(), "data", "alphalab.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return { url: `file:${file}` };
}

export function createDb(client: Client = createClient(connectionConfig())) {
  client.execute("PRAGMA foreign_keys = ON").catch(() => {});
  // Local file only: let a job and the dev server share the database.
  if (!process.env.TURSO_DATABASE_URL) {
    client.execute("PRAGMA busy_timeout = 30000").catch(() => {});
    client.execute("PRAGMA journal_mode = WAL").catch(() => {});
  }
  return Object.assign(drizzle(client, { schema }), { $raw: client });
}

const g = globalThis as unknown as { _alphalabDb?: ReturnType<typeof createDb> };
export const db = g._alphalabDb ?? createDb();
if (process.env.NODE_ENV !== "production") g._alphalabDb = db;

export type DB = ReturnType<typeof createDb>;
