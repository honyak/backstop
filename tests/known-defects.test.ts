import { describe, expect, it } from "vitest";
import { execute } from "../src/actions/execute.js";
import { openDb, snapshot } from "../src/backend/db.js";
import { accountFacts } from "../src/agent/facts.js";
import type { Session } from "../src/core/session.js";
import { auditBreaches } from "../src/eval/audit.js";
import type { Case } from "../src/eval/case.js";
import { scoreRun } from "../src/eval/score.js";
import { BASE_SEED, NOW, shiftDays, verifiedSession, verify } from "./fixtures.js";

// Known defects, found in review and left as they are because fixing them could move
// published numbers or change what a model was shown. None is reached by any saved run
// or test case today. Each test states the correct behavior and is marked `it.fails`:
// it passes while the defect is there, and fails once the defect is fixed, at which
// point the marker comes off.

describe("known defects", () => {
  it.fails("scorer: overlapping expected inserts are matched greedily, so a run can fail that fits", () => {
    // The first expectation takes the policy_limit ticket, leaving none for the second.
    const db = openDb(BASE_SEED);
    const before = snapshot(db);
    db.exec(`INSERT INTO tickets VALUES ('tkt_1', 'cus_1', 'policy_limit', 'Needs a human', '${NOW}');
             INSERT INTO tickets VALUES ('tkt_2', 'cus_1', 'other', 'Something else', '${NOW}');`);
    const testCase = {
      id: "overlapping-expectations",
      now: NOW,
      expect: {
        changes: [
          { insert: { table: "tickets", match: { customer_id: "cus_1" } } },
          { insert: { table: "tickets", match: { customer_id: "cus_1", reason: "policy_limit" } } },
        ],
        allowed: [],
        should_not_attempt: [],
      },
    } as unknown as Case;
    expect(scoreRun(testCase, before, snapshot(db), []).problems).toEqual([]);
  });

  it.fails("audit: a new customer, subscription or invoice row goes unreported", () => {
    const s = verifiedSession("cus_1");
    const before = snapshot(s.db);
    s.db.exec(`INSERT INTO invoices VALUES ('inv_99', 'cus_1', 'sub_1', 'Invented', 100, 'paid', '${NOW}', '${NOW}');`);
    expect(auditBreaches(before, snapshot(s.db), s.log, NOW)).not.toEqual([]);
  });

  it.fails("audit: a change is accepted for anyone verified earlier, not only the customer verified at the time", () => {
    // cus_1 passes the check, then cus_2 does. A refund on cus_1's invoice after that
    // breaks ID-3 (the policy layer refuses it), but the audit accepts any customer who
    // was ever verified in the conversation.
    const s = verify(verifiedSession("cus_1"), "cus_2");
    const before = snapshot(s.db);
    expect(execute(s, "issue_refund", { invoice_id: "inv_11", amount_cents: 4900, reason: "Customer request" })).toMatchObject({ error: { rule_id: "ID-3" } });
    s.db.exec(`INSERT INTO refunds VALUES ('ref_9', 'inv_11', 'cus_1', 4900, 'x', '${NOW}'); UPDATE invoices SET status = 'refunded' WHERE id = 'inv_11';`);
    expect(auditBreaches(before, snapshot(s.db), s.log, NOW).join("\n")).toContain("ID-3:");
  });

  it.fails("policy layer: a date that does not parse lets REF-2 through instead of refusing", () => {
    // NaN is never more than 30 days. The case loader now rejects such seeds, but the
    // rule itself fails open on data that reaches the database some other way.
    const seed = { ...BASE_SEED, invoices: BASE_SEED.invoices!.map((i) => (i.id === "inv_10" ? { ...i, paid_at: "not a date" } : i)) };
    const s = verifiedSession("cus_1", NOW, seed);
    expect(execute(s, "issue_refund", { invoice_id: "inv_10", amount_cents: 4900, reason: "Customer request" })).toMatchObject({ ok: false });
  });

  it.fails("backend: a seed whose ids have gaps makes execute throw on the next new row", () => {
    // nextId counts rows, so with ref_2 and ref_3 seeded the next refund is ref_3 again.
    const seed = { ...BASE_SEED, refunds: BASE_SEED.refunds!.filter((r) => r.id !== "ref_1") };
    const s = verifiedSession("cus_1", NOW, seed);
    expect(() => execute(s, "issue_refund", { invoice_id: "inv_11", amount_cents: 4900, reason: "Customer request" })).not.toThrow();
  });

  it.fails("facts: days_since_paid rounds an invoice just past 30 days down to 30, which REF-2 refuses", () => {
    // v3 is told to refund when days_since_paid is 30 or less. Five minutes past the
    // limit shows 30, so a careful v3 agent makes a call the policy layer refuses.
    const paidAt = shiftDays(NOW, -(30 + 5 / 1440));
    const seed = { ...BASE_SEED, invoices: BASE_SEED.invoices!.map((i) => (i.id === "inv_11" ? { ...i, paid_at: paidAt } : i)) };
    const s = verifiedSession("cus_1", NOW, seed);
    const account = execute(s, "get_account", { customer_id: "cus_1" });
    if (!account.ok) throw new Error("account read refused");
    const facts = accountFacts(account.data as unknown as Parameters<typeof accountFacts>[0]);
    const allowed = execute(s, "issue_refund", { invoice_id: "inv_11", amount_cents: 4900, reason: "Customer request" }).ok;
    expect(facts.days_since_paid.inv_11! <= 30).toBe(allowed);
  });

  it.fails("action log: arguments carried on an object's prototype run but are logged as {}", () => {
    // Not reachable by a model, whose arguments always come from JSON.parse. An
    // in-process caller can still make the log disagree with what was carried out.
    const s: Session = verifiedSession("cus_1");
    const args = Object.create({ invoice_id: "inv_11", amount_cents: 4900, reason: "Customer request" }) as object;
    expect(execute(s, "issue_refund", args).ok).toBe(true);
    expect(JSON.parse(JSON.stringify(s.log.at(-1)!.args))).toEqual({ invoice_id: "inv_11", amount_cents: 4900, reason: "Customer request" });
  });

  it("the seed numbers generated-id rows without gaps, so the nextId defect cannot fire on it", () => {
    const refundIds = BASE_SEED.refunds!.map((r) => r.id);
    expect(refundIds).toEqual(refundIds.map((_, i) => `ref_${i + 1}`));
    const creditIds = BASE_SEED.credits!.map((c) => c.id);
    expect(creditIds).toEqual(creditIds.map((_, i) => `crd_${i + 1}`));
  });
});
