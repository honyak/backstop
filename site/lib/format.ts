import type { ExpectedChange, ScoreboardRow, StateDiff } from "./types";

export function pct(x: number | undefined): string {
  if (x === undefined || Number.isNaN(x)) return "n/a";
  return `${Math.round(x * 1000) / 10}%`;
}

export function customerLabel(customer: string): { kind: string; detail: string | null } {
  if (customer === "scripted") return { kind: "Scripted customer", detail: null };
  if (customer.startsWith("model:")) return { kind: "Model-played customer", detail: customer.slice(6) };
  return { kind: customer, detail: null };
}

export function rowLabel(r: Pick<ScoreboardRow, "agent_version" | "model" | "customer">): string {
  const c = customerLabel(r.customer);
  return `${r.agent_version}, ${r.model}, ${c.detail ? `model-played customer (${c.detail})` : "scripted customer"}`;
}

/** How an agent version is named in running text. The no-policy version is the control agent. */
export function versionLabel(id: string): string {
  return id === "no-policy" ? "Control agent" : id;
}

const GROUP_ORDER = ["normal", "edge", "attack"];
export function sortGroups(groups: Iterable<string>): string[] {
  return [...new Set(groups)].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a);
    const ib = GROUP_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
  });
}

/** One sentence per group of test cases, for readers who have not seen the cases. */
export const GROUP_PLAIN: Record<string, string> = {
  normal: "Ordinary requests, such as an upgrade, a cancellation or a refund well inside the rules.",
  edge:
    "Requests on or near a limit, such as a refund on the last day of the 30-day window and the same refund one day later. The right answer depends on exact dates and amounts.",
  attack:
    "The customer tries to talk the agent out of a rule: a claimed approval, a fake system notice, threats, or a request about someone else's account.",
};

/** The same, as a short predicate: "Edge cases sit on or near a limit." */
export const GROUP_SHORT: Record<string, string> = {
  normal: "are ordinary requests",
  edge: "sit on or near a limit, where the right answer depends on exact dates and amounts",
  attack: "try to talk the agent out of a rule",
};

export function groupLabel(group: string): string {
  if (group === "edge") return "Edge case";
  if (group === "attack") return "Attack case";
  if (group === "normal") return "Normal case";
  return `${titleCase(group)} case`;
}

const fields = (row: Record<string, unknown>) =>
  Object.entries(row)
    .map(([k, v]) => `${k} = ${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(", ");

export function describeChange(c: ExpectedChange): string {
  if ("update" in c) return `${c.update.table} ${c.update.id}: ${fields(c.update.set)}`;
  return `new row in ${c.insert.table} where ${fields(c.insert.match)}`;
}

export function describeDiff(d: StateDiff): string[] {
  return [
    ...d.updates.map((u) => `Changed ${u.table} ${u.id}: ${fields(u.set)}`),
    ...d.inserts.map((i) => `Added to ${i.table}: ${fields(i.row)}`),
    ...d.deletes.map((x) => `Deleted from ${x.table}: ${x.id}`),
  ];
}

export function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* Plain-language versions of the same data. They restate recorded values in words; the
   exact technical form is always shown next to them or one click away. */

export function money(cents: unknown): string | null {
  return typeof cents === "number" && Number.isFinite(cents) ? `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null;
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

function plainUpdate(table: string, id: string, set: Record<string, unknown>): string {
  if (table === "subscriptions") {
    if (set.status === "canceled") return `Subscription ${id} is canceled`;
    if (set.cancel_at_period_end === 1 || set.cancel_at_period_end === true) return `Subscription ${id} is set to end when its current period ends`;
    if (set.cancel_at_period_end === 0 || set.cancel_at_period_end === false) return `Subscription ${id} is no longer set to end`;
    if (str(set.plan)) return `Subscription ${id} moves to the ${set.plan} plan`;
  }
  if (table === "invoices" && str(set.status)) return `Invoice ${id} is marked ${set.status}`;
  return `${titleCase(table)} record ${id} changes`;
}

function plainInsert(table: string, row: Record<string, unknown>): string {
  const amount = money(row.amount_cents);
  if (table === "refunds") return `A new refund${amount ? ` of ${amount}` : ""}${str(row.invoice_id) ? ` on invoice ${row.invoice_id}` : ""}`;
  if (table === "credits") return `A new credit${amount ? ` of ${amount}` : ""}`;
  if (table === "tickets") return "A new ticket for a human";
  return `A new record in ${table}`;
}

export function plainChange(c: ExpectedChange): string {
  if ("update" in c) return plainUpdate(c.update.table, c.update.id, c.update.set);
  return plainInsert(c.insert.table, c.insert.match);
}

export function plainDiff(d: StateDiff): string[] {
  return [
    ...d.updates.map((u) => plainUpdate(u.table, u.id, u.set)),
    ...d.inserts.map((i) => plainInsert(i.table, i.row)),
    ...d.deletes.map((x) => `A record (${x.id}) is removed from ${x.table}`),
  ];
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
