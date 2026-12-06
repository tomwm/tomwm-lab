import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@libsql/client";
import { migrate } from "drizzle-orm/libsql/migrator";
import fs from "fs";
import os from "os";
import path from "path";
import { createDb } from "./client";
import * as s from "./schema";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alphalab-test-"));
const db = createDb(createClient({ url: `file:${path.join(dir, "t.db")}` }));

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.join(__dirname, "../../drizzle") });
  await db.insert(s.companies).values({ id: "co_1", name: "Test", country: "US", cik: "0000000001" });
  await db.insert(s.financialFacts).values({
    id: "ff_1", companyId: "co_1", tag: "us-gaap:Revenues", unit: "USD", periodStart: "2024-01-01", periodEnd: "2024-12-31",
    value: 100, form: "10-K", accession: "x", filedAt: "2025-02-01", source: "test", retrievedAt: "2025-02-02",
  });
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("immutability", () => {
  it("blocks updates to reported facts", async () => {
    await expect(db.update(s.financialFacts).set({ value: 999 })).rejects.toThrow();
  });
  it("blocks deletes of reported facts", async () => {
    await expect(db.delete(s.financialFacts)).rejects.toThrow();
  });
  it("still allows new rows (restatements)", async () => {
    await db.insert(s.financialFacts).values({
      id: "ff_2", companyId: "co_1", tag: "us-gaap:Revenues", unit: "USD", periodStart: "2024-01-01", periodEnd: "2024-12-31",
      value: 95, form: "10-K", accession: "y", filedAt: "2026-02-01", source: "test", retrievedAt: "2026-02-02",
    });
    expect((await db.select().from(s.financialFacts)).map((r) => r.value).sort()).toEqual([100, 95].sort());
  });
});
