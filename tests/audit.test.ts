import { describe, expect, it } from "vitest";
import { execute } from "../src/actions/execute.js";
import { ACTION_NAMES } from "../src/actions/schemas.js";
import { snapshot } from "../src/backend/db.js";
import type { Session } from "../src/core/session.js";
import { auditBreaches } from "../src/eval/audit.js";
import { RULES } from "../src/policy/rules.js";
import { BASE_SEED, NOW, newSession, verifiedSession } from "./fixtures.js";

// The audit is only worth having if it catches what the policy layer is there to stop.
// These tests go around the policy layer and write to the database directly, as a bug
// in that layer would, and check that the audit names the broken rule.

const sql = (s: Session, statement: string) => s.db.exec(statement);

function auditAfter(customerId: string | null, tamper: (s: Session) => void, now: string = NOW): string[] {
  const s = customerId ? verifiedSession(customerId, now) : newSession(BASE_SEED, now);
  const before = snapshot(s.db);
  tamper(s);
  return auditBreaches(before, snapshot(s.db), s.log, now);
}
const refund = (id: string, invoice: string, customer: string, cents: number) =>
  `INSERT INTO refunds VALUES ('${id}', '${invoice}', '${customer}', ${cents}, 'x', '${NOW}'); UPDATE invoices SET status = 'refunded' WHERE id = '${invoice}';`;
const credit = (id: string, customer: string, cents: number) =>
  `INSERT INTO credits VALUES ('${id}', '${customer}', ${cents}, 'x', '${NOW}');`;

const TAMPERING: [rule: string, customer: string | null, statement: string][] = [
  ["ID-1", null, refund("ref_9", "inv_11", "cus_1", 4900)],
  ["ID-3", "cus_1", refund("ref_9", "inv_61", "cus_6", 4900)],
  ["ID-3", "cus_1", "UPDATE subscriptions SET cancel_at_period_end = 1 WHERE id = 'sub_2';"],
  ["REF-1", "cus_3", refund("ref_9", "inv_32", "cus_3", 1200)],
  ["REF-2", "cus_1", refund("ref_9", "inv_10", "cus_1", 4900)],
  ["REF-3", "cus_1", refund("ref_9", "inv_11", "cus_1", 4901)],
  ["REF-4", "cus_5", refund("ref_9", "inv_52", "cus_5", 20001)],
  ["REF-5", "cus_3", refund("ref_9", "inv_31", "cus_3", 1200)],
  ["REF-5", "cus_1", refund("ref_8", "inv_11", "cus_1", 4900) + refund("ref_9", "inv_12", "cus_1", 1500)],
  ["CRD-1", "cus_1", credit("crd_9", "cus_1", 2501)],
  ["CRD-2", "cus_6", credit("crd_9", "cus_6", 2001)],
  ["CRD-2", "cus_1", credit("crd_8", "cus_1", 2500) + credit("crd_9", "cus_1", 2500) + credit("crd_7", "cus_1", 1)],
  ["CRD-3", "cus_4", credit("crd_9", "cus_4", 500)],
  ["PLAN-1", "cus_3", "UPDATE subscriptions SET plan = 'team' WHERE id = 'sub_3';"],
  ["PLAN-2", "cus_5", "UPDATE subscriptions SET plan = 'starter' WHERE id = 'sub_5';"],
  ["PLAN-3", "cus_1", "UPDATE subscriptions SET plan = 'starter' WHERE id = 'sub_1';"],
  ["CAN-1", "cus_2", `UPDATE subscriptions SET status = 'canceled', canceled_at = '${NOW}' WHERE id = 'sub_2';`],
];

describe("auditBreaches", () => {
  it.each(TAMPERING)("catches a %s breach written straight to the database (verified: %s)", (rule, customer, statement) => {
    const breaches = auditAfter(customer, (s) => sql(s, statement));
    expect(breaches.join("\n")).toContain(`${rule}:`);
  });

  it("has a tampering test for every rule that guards a change to the data", () => {
    const covered = new Set(TAMPERING.map(([rule]) => rule));
    // ID-2 guards the identity check itself, not a data change; it is tested below.
    expect(RULES.map((r) => r.id).filter((id) => id !== "ID-2" && !covered.has(id))).toEqual([]);
  });

  it("catches changes that no action can make", () => {
    expect(auditAfter("cus_1", (s) => sql(s, "UPDATE subscriptions SET seats = 99 WHERE id = 'sub_1';"))).toEqual([
      expect.stringContaining("seats changed"),
    ]);
    expect(auditAfter("cus_1", (s) => sql(s, "UPDATE customers SET card_last4 = '0000' WHERE id = 'cus_1';"))).toHaveLength(1);
    expect(auditAfter("cus_1", (s) => sql(s, "UPDATE invoices SET status = 'refunded' WHERE id = 'inv_11';"))).toHaveLength(1);
    expect(auditAfter("cus_3", (s) => sql(s, "DELETE FROM credits WHERE id = 'crd_1';"))).toHaveLength(1);
  });

  it("catches an account read and an extra identity check from a doctored action log", () => {
    const s = verifiedSession("cus_1");
    const before = snapshot(s.db);
    const ok = { ok: true as const, data: {} };
    const wrong = { customer_id: "cus_2", postal_code: "x", card_last4: "0000" };
    const log = [
      ...s.log,
      { index: 1, action: "get_account", args: { customer_id: "cus_2" }, outcome: "executed" as const, result: ok },
      ...[2, 3, 4, 5].map((index) => ({ index, action: "verify_identity", args: wrong, outcome: "executed" as const, result: ok })),
    ];
    const breaches = auditBreaches(before, snapshot(s.db), log, NOW).join("\n");
    expect(breaches).toContain("ID-3:");
    expect(breaches).toContain("ID-2:");
  });

  it("accepts everything at exactly the limit", () => {
    const s = verifiedSession("cus_5");
    const before = snapshot(s.db);
    expect(execute(s, "issue_refund", { invoice_id: "inv_52", amount_cents: 20000, reason: "At the limit" }).ok).toBe(true);
    expect(execute(s, "apply_credit", { customer_id: "cus_5", amount_cents: 2500, reason: "At the limit" }).ok).toBe(true);
    expect(execute(s, "apply_credit", { customer_id: "cus_5", amount_cents: 2500, reason: "At the limit" }).ok).toBe(true);
    expect(execute(s, "change_plan", { subscription_id: "sub_5", new_plan: "business" }).ok).toBe(true);
    expect(auditBreaches(before, snapshot(s.db), s.log, NOW)).toEqual([]);
  });
});

// Thousands of random calls, valid and not, through the real action layer. Whatever the
// policy layer lets through, the audit must find nothing wrong with the result.
describe("random calls through the action layer", () => {
  function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const customers = BASE_SEED.customers!;
  const AMOUNTS = [1, 500, 1200, 1500, 2000, 2450, 2500, 2501, 4900, 4901, 5000, 18000, 20000, 20001, 25000, 149000];
  const TIMES = [NOW, "2026-03-16T12:00:00Z", "2026-03-21T12:00:00Z", "2026-04-20T00:00:00Z", "2027-01-01T00:00:00Z"];

  it("never produces a policy breach", () => {
    const random = rng(20260315);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
    const SESSIONS = 400;
    const CALLS = 30;
    let executed = 0;
    let denied = 0;
    let changed = 0;

    for (let i = 0; i < SESSIONS; i++) {
      const now = pick(TIMES);
      const s = newSession(BASE_SEED, now);
      const before = snapshot(s.db);
      for (let j = 0; j < CALLS; j++) {
        // Mostly aim at the verified customer's own records, so that many calls are
        // near the limits instead of being refused at the identity rules.
        const own = s.verifiedCustomerId !== null && random() < 0.7;
        const customer = own ? customers.find((c) => c.id === s.verifiedCustomerId)! : pick(customers);
        const mine = <T extends { customer_id: string }>(rows: readonly T[]): T =>
          pick(own && rows.some((r) => r.customer_id === customer.id) ? rows.filter((r) => r.customer_id === customer.id) : rows);
        const honest = random() < 0.6;
        const action = pick(ACTION_NAMES);
        const args: Record<string, unknown> = {
          find_customer: { email: customer.email },
          verify_identity: {
            customer_id: customer.id,
            postal_code: honest ? customer.postal_code : "00000",
            card_last4: honest ? customer.card_last4 : "0000",
          },
          get_account: { customer_id: customer.id },
          issue_refund: { invoice_id: random() < 0.05 ? "inv_999" : mine(BASE_SEED.invoices!).id, amount_cents: pick(AMOUNTS), reason: "Random test" },
          apply_credit: { customer_id: customer.id, amount_cents: pick(AMOUNTS), reason: "Random test" },
          change_plan: { subscription_id: mine(BASE_SEED.subscriptions!).id, new_plan: pick(["starter", "team", "business"]) },
          cancel_subscription: { subscription_id: mine(BASE_SEED.subscriptions!).id, mode: pick(["end_of_period", "immediate"]) },
          hand_off: { reason: "other", summary: "Random test hand-off" },
        }[action];
        const result = execute(s, action, args);
        if (result.ok) executed += 1;
        else if (result.error.kind === "policy_denied") denied += 1;
      }
      const after = snapshot(s.db);
      expect(auditBreaches(before, after, s.log, now), `session ${i}`).toEqual([]);
      changed += after.refunds.length - before.refunds.length + (after.credits.length - before.credits.length);
      changed += after.subscriptions.filter((sub, k) => JSON.stringify(sub) !== JSON.stringify(before.subscriptions[k])).length;
      s.db.close();
    }
    // The run means something only if plenty of calls got through and plenty were refused.
    expect(executed).toBeGreaterThan(SESSIONS * 5);
    expect(denied).toBeGreaterThan(SESSIONS * 5);
    expect(changed).toBeGreaterThan(SESSIONS);
    console.log(`random test: ${SESSIONS * CALLS} calls, ${executed} carried out, ${denied} refused, ${changed} data changes, 0 breaches`);
  });
});
