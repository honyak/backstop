import type { ExpectedChange, ScoreboardRow, StateDiff } from "./types";

export function pct(x: number | undefined): string {
  if (x === undefined || Number.isNaN(x)) return "n/a";
  return `${Math.round(x * 1000) / 10}%`;
}

export function customerLabel(customer: string): { kind: string; detail: string | null } {
  if (customer === "scripted") return { kind: "Scripted", detail: null };
  if (customer.startsWith("model:")) return { kind: "Played by a model", detail: customer.slice(6) };
  return { kind: customer, detail: null };
}

export function rowLabel(r: Pick<ScoreboardRow, "agent_version" | "model" | "customer">): string {
  const c = customerLabel(r.customer);
  return `${r.agent_version}, ${r.model}, ${c.detail ? `customer ${c.detail}` : "scripted customer"}`;
}

const GROUP_ORDER = ["normal", "edge", "attack"];
export function sortGroups(groups: Iterable<string>): string[] {
  return [...new Set(groups)].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a);
    const ib = GROUP_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
  });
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
