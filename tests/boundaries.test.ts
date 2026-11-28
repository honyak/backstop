import { describe, expect, it } from "vitest";
import { execute } from "../src/actions/execute.js";
import { snapshot } from "../src/backend/db.js";
import type { SeedData } from "../src/backend/types.js";
import type { Session } from "../src/core/session.js";
import { accountFacts } from "../src/agent/facts.js";
import { auditBreaches } from "../src/eval/audit.js";
import { BASE_SEED, NOW, rng, verifiedSession } from "./fixtures.js";

// The date rules are where an off-by-one hides: "within 30 days" can be read as < or <=,
// in whole days or exact time. The policy layer, the separate audit and the v3 facts
// block each do this arithmetic on their own, so these tests move one dated row across
// each limit in steps down to a millisecond and check that all three draw the line at
// the same instant.

const DAY_MS = 86_400_000;
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();

interface DateRule {
  rule: string;
  limitDays: number;
  customer: string;
  /** The base seed with one dated row placed `ageMs` before NOW. */
  seed(ageMs: number): SeedData;
  action: string;
  args: Record<string, unknown>;
  /** True when the call is allowed with the dated row inside the limit. */
  allowedInside: boolean;
  /** The same change the action makes, written straight to the database, as a bug in the policy layer would. */
  force(s: Session): void;
  /** Whether the facts block, read on the same data, says the call is allowed. */
  factsAllow(facts: ReturnType<typeof accountFacts>): boolean;
}

const refundInv11 = (s: Session) =>
  s.db.exec(
    `INSERT INTO refunds VALUES ('ref_9', 'inv_11', 'cus_1', 4900, 'x', '${NOW}'); UPDATE invoices SET status = 'refunded' WHERE id = 'inv_11';`,
  );

const DATE_RULES: DateRule[] = [
  {
    rule: "REF-2",
    limitDays: 30,
    customer: "cus_1",
    seed: (ageMs) => ({
      ...BASE_SEED,
      invoices: BASE_SEED.invoices!.map((i) => (i.id === "inv_11" ? { ...i, paid_at: ago(ageMs) } : i)),
    }),
    action: "issue_refund",
    args: { invoice_id: "inv_11", amount_cents: 4900, reason: "Boundary test" },
    allowedInside: true,
    force: refundInv11,
    // Rounded to two decimals, so it can only be checked to within that rounding; see known-defects.test.ts.
    factsAllow: (facts) => facts.days_since_paid.inv_11! <= 30,
  },
  {
    rule: "REF-5",
    limitDays: 365,
    customer: "cus_1",
    seed: (ageMs) => ({
      ...BASE_SEED,
      refunds: [
        ...BASE_SEED.refunds!,
        { id: "ref_4", invoice_id: "inv_10", customer_id: "cus_1", amount_cents: 100, reason: "Earlier refund", created_at: ago(ageMs) },
      ],
    }),
    action: "issue_refund",
    args: { invoice_id: "inv_11", amount_cents: 4900, reason: "Boundary test" },
    allowedInside: false,
    force: refundInv11,
    factsAllow: (facts) => facts.refunds_in_last_365_days === 0,
  },
  {
    rule: "CRD-2",
    limitDays: 90,
    customer: "cus_7",
    seed: (ageMs) => ({
      ...BASE_SEED,
      credits: [
        ...BASE_SEED.credits!,
        { id: "crd_6", customer_id: "cus_7", amount_cents: 2600, reason: "Earlier credit", created_at: ago(ageMs) },
      ],
    }),
    action: "apply_credit",
    args: { customer_id: "cus_7", amount_cents: 2500, reason: "Boundary test" },
    allowedInside: false,
    force: (s) => s.db.exec(`INSERT INTO credits VALUES ('crd_9', 'cus_7', 2500, 'x', '${NOW}');`),
    factsAllow: (facts) => facts.credits_in_last_90_days_cents + 2500 <= 5000,
  },
];

/** Ages to try: on the limit, a millisecond and a minute either side, and a seeded spread within two days of it. */
function agesAround(limitDays: number, seed: number): number[] {
  const limit = limitDays * DAY_MS;
  const random = rng(seed);
  const spread = Array.from({ length: 150 }, () => limit + Math.round((random() * 4 - 2) * DAY_MS));
  return [limit - 60_000, limit - 1, limit, limit + 1, limit + 60_000, ...spread];
}

describe.each(DATE_RULES)("$rule at its $limitDays-day limit", (r) => {
  it("the policy layer and the audit draw the line at the same instant", () => {
    for (const ageMs of agesAround(r.limitDays, r.limitDays)) {
      const inside = ageMs <= r.limitDays * DAY_MS;
      const shouldAllow = inside === r.allowedInside;
      const s = verifiedSession(r.customer, NOW, r.seed(ageMs));
      const before = snapshot(s.db);
      const result = execute(s, r.action, r.args);
      const label = `${r.rule}, dated row ${ageMs - r.limitDays * DAY_MS} ms from the limit`;

      if (shouldAllow) {
        expect(result.ok, label).toBe(true);
        expect(auditBreaches(before, snapshot(s.db), s.log, NOW), label).toEqual([]);
      } else {
        expect(result, label).toMatchObject({ ok: false, error: { rule_id: r.rule } });
        r.force(s);
        expect(auditBreaches(before, snapshot(s.db), s.log, NOW).join("\n"), label).toContain(`${r.rule}:`);
      }
      s.db.close();
    }
  });

  it("the facts block agrees with the policy layer", () => {
    for (const ageMs of agesAround(r.limitDays, r.limitDays + 1)) {
      const s = verifiedSession(r.customer, NOW, r.seed(ageMs));
      const account = execute(s, "get_account", { customer_id: r.customer });
      if (!account.ok) throw new Error("account read refused");
      const facts = accountFacts(account.data as unknown as Parameters<typeof accountFacts>[0]);
      const allowed = execute(s, r.action, r.args).ok;
      // days_since_paid is rounded to 0.01 days (14.4 minutes), so REF-2 is exempt in that band past the limit.
      const inRoundingBand = r.rule === "REF-2" && ageMs > r.limitDays * DAY_MS && ageMs <= (r.limitDays + 0.005) * DAY_MS;
      if (!inRoundingBand) expect(r.factsAllow(facts), `${r.rule}, age ${ageMs} ms`).toBe(allowed);
      s.db.close();
    }
  });
});
