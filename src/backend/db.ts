import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { TABLE_NAMES, type SeedData, type Tables } from "./types.js";

const SCHEMA = `
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  postal_code TEXT NOT NULL,
  card_last4 TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'closed')),
  created_at TEXT NOT NULL
);
CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  plan TEXT NOT NULL CHECK (plan IN ('starter', 'team', 'business')),
  billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'annual')),
  seats INTEGER NOT NULL CHECK (seats > 0),
  status TEXT NOT NULL CHECK (status IN ('active', 'past_due', 'canceled')),
  started_at TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
  canceled_at TEXT
);
CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  subscription_id TEXT NOT NULL REFERENCES subscriptions(id),
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('paid', 'open', 'refunded')),
  issued_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE TABLE refunds (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE credits (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  customer_id TEXT REFERENCES customers(id),
  reason TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

/** Columns that get a default when a seed row leaves them out. */
const SEED_DEFAULTS: { [K in keyof Tables]?: Partial<Tables[K][number]> } = {
  customers: { status: "active" },
  subscriptions: { status: "active", cancel_at_period_end: 0, canceled_at: null },
  invoices: { status: "paid" },
};

export type Db = DatabaseSync;

/** Opens a fresh in-memory database and loads the seed rows. One database per test case. */
export function openDb(seed: SeedData = {}): Db {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  for (const table of TABLE_NAMES) {
    for (const row of seed[table] ?? []) {
      insert(db, table, { ...SEED_DEFAULTS[table], ...row } as Tables[typeof table][number]);
    }
  }
  return db;
}

export function insert<T extends keyof Tables>(db: Db, table: T, row: Tables[T][number]): void {
  const columns = Object.keys(row);
  const sql = `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;
  db.prepare(sql).run(...(Object.values(row) as SQLInputValue[]));
}

export function getById<T extends keyof Tables>(db: Db, table: T, id: string): Tables[T][number] | undefined {
  return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as Tables[T][number] | undefined;
}

export function selectAll<T extends keyof Tables>(
  db: Db,
  table: T,
  where = "1 = 1",
  ...params: SQLInputValue[]
): Tables[T] {
  return db.prepare(`SELECT * FROM ${table} WHERE ${where} ORDER BY id`).all(...params) as unknown as Tables[T];
}

/** Next id for a table that the agent's actions write to, for example "ref_3". */
export function nextId(db: Db, table: "refunds" | "credits" | "tickets"): string {
  const prefix = { refunds: "ref", credits: "crd", tickets: "tkt" }[table];
  const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  return `${prefix}_${row.n + 1}`;
}

/** The whole database as plain data, in a stable order. Used to score the final state. */
export function snapshot(db: Db): Tables {
  const out = {} as Record<string, unknown>;
  for (const table of TABLE_NAMES) {
    out[table] = selectAll(db, table).map((row) => ({ ...row }));
  }
  return out as unknown as Tables;
}
