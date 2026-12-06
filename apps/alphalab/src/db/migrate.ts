import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb } from "./client";

// Applies drizzle/ migrations (including the hand-written trigger migration,
// which `drizzle-kit push` would skip). Use this, never push.
const db = createDb();
await migrate(db, { migrationsFolder: "./drizzle" });
console.log("migrations applied");
