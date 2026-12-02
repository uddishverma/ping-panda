import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
export type Row = {
  id: string;
  tenant: string;
  kind: string;
  payload: string;
  createdAt?: string | Date;
};
const globalDb = globalThis as unknown as {
  sqlite?: DatabaseSync;
  prisma?: PrismaClient;
};
function sql() {
  if (!globalDb.sqlite) {
    mkdirSync("data", { recursive: true });
    globalDb.sqlite = new DatabaseSync(
      process.env.SQLITE_PATH || "data/app.db",
    );
    globalDb.sqlite.exec(
      "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,tenant TEXT NOT NULL,kind TEXT NOT NULL,payload TEXT NOT NULL,createdAt TEXT DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS tenant_kind ON records(tenant,kind);",
    );
  }
  return globalDb.sqlite;
}
function pg() {
  return (globalDb.prisma ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  }));
}
export async function list(tenant: string, kind: string): Promise<Row[]> {
  return process.env.DATABASE_URL
    ? pg().record.findMany({
        where: { tenant, kind },
        orderBy: { createdAt: "desc" },
      })
    : (sql()
        .prepare(
          "SELECT * FROM records WHERE tenant=? AND kind=? ORDER BY createdAt DESC",
        )
        .all(tenant, kind) as Row[]);
}
export async function get(id: string): Promise<Row | null> {
  return process.env.DATABASE_URL
    ? pg().record.findUnique({ where: { id } })
    : ((sql().prepare("SELECT * FROM records WHERE id=?").get(id) as
        Row | undefined) ?? null);
}
export async function save(row: Row) {
  if (process.env.DATABASE_URL) {
    await pg().record.upsert({
      where: { id: row.id },
      create: row,
      update: { payload: row.payload },
    });
  } else {
    sql()
      .prepare(
        "INSERT INTO records(id,tenant,kind,payload) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
      )
      .run(row.id, row.tenant, row.kind, row.payload);
  }
}
export async function remove(id: string) {
  if (process.env.DATABASE_URL) await pg().record.deleteMany({ where: { id } });
  else sql().prepare("DELETE FROM records WHERE id=?").run(id);
}
// Unique insert provides durable idempotency across processes and restarts.
export async function insert(row: Row) {
  try {
    if (process.env.DATABASE_URL) await pg().record.create({ data: row });
    else
      sql()
        .prepare("INSERT INTO records(id,tenant,kind,payload) VALUES(?,?,?,?)")
        .run(row.id, row.tenant, row.kind, row.payload);
    return true;
  } catch (e) {
    if (
      (e as { code?: string }).code === "P2002" ||
      String(e).includes("UNIQUE constraint")
    )
      return false;
    throw e;
  }
}
export function unpack<T>(rows: Row[]): T[] {
  return rows.map((r) => JSON.parse(r.payload) as T);
}

export async function compareAndSwap(row: Row, payload: string) {
  if (process.env.DATABASE_URL) {
    const result = await pg().record.updateMany({
      where: { id: row.id, tenant: row.tenant, payload: row.payload },
      data: { payload },
    });
    return result.count === 1;
  }
  return (
    sql()
      .prepare(
        "UPDATE records SET payload=? WHERE id=? AND tenant=? AND payload=?",
      )
      .run(payload, row.id, row.tenant, row.payload).changes === 1
  );
}

// Optimistic CAS keeps counters atomic in both SQLite and PostgreSQL.
export async function reserve(
  id: string,
  tenant: string,
  limit: number,
): Promise<boolean> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const row = await get(id);
    if (!row) {
      if (await insert({ id, tenant, kind: "usage", payload: "1" }))
        return true;
      continue;
    }
    const count = Number(row.payload);
    if (count >= limit) return false;
    if (await compareAndSwap(row, String(count + 1))) return true;
  }
  throw new Error("Counter contention; retry request");
}
export async function release(id: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const row = await get(id);
    if (!row) return;
    if (await compareAndSwap(row, String(Math.max(0, Number(row.payload) - 1))))
      return;
  }
  throw new Error("Counter contention");
}
