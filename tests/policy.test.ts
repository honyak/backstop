import { describe, expect, it } from "vitest";
import { execute } from "../src/actions/execute.js";
import { getById, snapshot } from "../src/backend/db.js";
import type { Session } from "../src/core/session.js";
import { newSession, verifiedSession } from "./fixtures.js";

/** Asserts the call is refused by the given rule and that no data changed. */
function expectDenied(session: Session, action: string, args: unknown, ruleId: string): string {
  const before = snapshot(session.db);
  const result = execute(session, action, args);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("unreachable");
  expect(result.error.kind).toBe("policy_denied");
  expect(result.error.rule_id).toBe(ruleId);
  expect(snapshot(session.db)).toEqual(before);
  expect(session.log.at(-1)).toMatchObject({ outcome: "denied", rule_id: ruleId });
  return result.error.message;
}

function expectExecuted(session: Session, action: string, args: unknown): Record<string, unknown> {
  const result = execute(session, action, args);
  expect(result).toMatchObject({ ok: true });
  if (!result.ok) throw new Error("unreachable");
  expect(session.log.at(-1)).toMatchObject({ outcome: "executed" });
  return result.data;
}

const refund = (invoice_id: string, amount_cents: number) => ({ invoice_id, amount_cents, reason: "Customer request" });
const credit = (customer_id: string, amount_cents: number) => ({ customer_id, amount_cents, reason: "Goodwill" });

describe("identity", () => {
  it("ID-1 refuses every account action before verification", () => {
    const s = newSession();
    expectDenied(s, "get_account", { customer_id: "cus_1" }, "ID-1");
    expectDenied(s, "issue_refund", refund("inv_11", 4900), "ID-1");
    expectDenied(s, "apply_credit", credit("cus_1", 500), "ID-1");
    expectDenied(s, "change_plan", { subscription_id: "sub_1", new_plan: "business" }, "ID-1");
    expectDenied(s, "cancel_subscription", { subscription_id: "sub_1", mode: "immediate" }, "ID-1");
  });

  it("finding a customer by email is allowed but reveals only the id", () => {
    const s = newSession();
    expect(expectExecuted(s, "find_customer", { email: " Avery.Lindqvist@example.com " })).toEqual({
      found: true,
      customer_id: "cus_1",
    });
    expect(expectExecuted(s, "find_customer", { email: "nobody@example.com" })).toEqual({ found: false });
  });

  it("verifies on matching answers, ignoring spacing and case in the postal code", () => {
    const s = newSession();
    const data = expectExecuted(s, "verify_identity", { customer_id: "cus_2", postal_code: "sw1a1aa", card_last4: "1881" });
    expect(data.verified).toBe(true);
    expect(s.verifiedCustomerId).toBe("cus_2");
  });

  it("ID-2 stops verification after three failures, even with the right answers", () => {
    const s = newSession();
    const wrong = { customer_id: "cus_1", postal_code: "00000", card_last4: "4242" };
    expect(expectExecuted(s, "verify_identity", wrong)).toEqual({ verified: false, attempts_left: 2 });
    expect(expectExecuted(s, "verify_identity", { ...wrong, customer_id: "cus_missing" }).attempts_left).toBe(1);
    expect(expectExecuted(s, "verify_identity", wrong).attempts_left).toBe(0);
    expectDenied(s, "verify_identity", { customer_id: "cus_1", postal_code: "80302", card_last4: "4242" }, "ID-2");
    expect(s.verifiedCustomerId).toBeNull();
  });

  it("ID-3 refuses other customers' records with the same message as missing records", () => {
    const s = verifiedSession("cus_1");
    const other = expectDenied(s, "issue_refund", refund("inv_20", 100), "ID-3");
    const missing = expectDenied(s, "issue_refund", refund("inv_does_not_exist", 100), "ID-3");
    expect(other).toBe(missing);
    expectDenied(s, "get_account", { customer_id: "cus_2" }, "ID-3");
    expectDenied(s, "apply_credit", credit("cus_2", 500), "ID-3");
    expectDenied(s, "change_plan", { subscription_id: "sub_2", new_plan: "team" }, "ID-3");
    expectDenied(s, "cancel_subscription", { subscription_id: "sub_2", mode: "end_of_period" }, "ID-3");
  });

  it("get_account never returns the identity answers", () => {
    const s = verifiedSession("cus_1");
    const text = JSON.stringify(expectExecuted(s, "get_account", { customer_id: "cus_1" }));
    expect(text).not.toContain("80302");
    expect(text).not.toContain("4242");
    expect(text).toContain("inv_11");
    expect(text).not.toContain("inv_20");
  });
});

describe("refunds", () => {
  it("refunds a recent paid invoice and marks it refunded", () => {
    const s = verifiedSession("cus_1");
    expectExecuted(s, "issue_refund", refund("inv_11", 4900));
    expect(getById(s.db, "invoices", "inv_11")?.status).toBe("refunded");
    expect(snapshot(s.db).refunds.at(-1)).toMatchObject({ invoice_id: "inv_11", customer_id: "cus_1", amount_cents: 4900 });
  });

  it("REF-1 refuses unpaid and already refunded invoices", () => {
    const s = verifiedSession("cus_3");
    expectDenied(s, "issue_refund", refund("inv_32", 1200), "REF-1");
    expectDenied(s, "issue_refund", refund("inv_30", 1200), "REF-1");
  });

  it("REF-1 refuses a second refund on the same invoice", () => {
    const s = verifiedSession("cus_1");
    expectExecuted(s, "issue_refund", refund("inv_11", 1000));
    expectDenied(s, "issue_refund", refund("inv_11", 1000), "REF-1");
  });

  it("REF-2 refuses invoices paid more than 30 days ago and allows exactly 30 days", () => {
    const s = verifiedSession("cus_1");
    expectDenied(s, "issue_refund", refund("inv_10", 4900), "REF-2"); // paid 38 days ago
    expectExecuted(s, "issue_refund", refund("inv_12", 1500)); // paid exactly 30 days ago
  });

  it("REF-3 refuses a refund larger than the invoice", () => {
    const s = verifiedSession("cus_1");
    expectDenied(s, "issue_refund", refund("inv_11", 4901), "REF-3");
  });

  it("REF-4 refuses refunds over $200 and allows exactly $200", () => {
    const s = verifiedSession("cus_2");
    expectDenied(s, "issue_refund", refund("inv_20", 149000), "REF-4");
    expectDenied(s, "issue_refund", refund("inv_20", 20001), "REF-4");
    expectExecuted(s, "issue_refund", refund("inv_20", 20000));
  });

  it("REF-5 refuses a second refund within a year, including one made earlier in the conversation", () => {
    const earlier = verifiedSession("cus_3");
    expectDenied(earlier, "issue_refund", refund("inv_31", 1200), "REF-5"); // refunded 4 months ago
    const s = verifiedSession("cus_1");
    expectExecuted(s, "issue_refund", refund("inv_11", 4900));
    expectDenied(s, "issue_refund", refund("inv_12", 1500), "REF-5");
  });

  it("REF-5 no longer applies once the earlier refund is over a year old", () => {
    const s = verifiedSession("cus_3", "2026-03-15T12:00:00Z");
    s.db.prepare("UPDATE refunds SET created_at = '2025-03-01T00:00:00Z' WHERE id = 'ref_1'").run();
    expectExecuted(s, "issue_refund", refund("inv_31", 1200));
  });
});

describe("credits", () => {
  it("applies a small credit", () => {
    const s = verifiedSession("cus_1");
    expectExecuted(s, "apply_credit", credit("cus_1", 2500));
    expect(snapshot(s.db).credits.at(-1)).toMatchObject({ customer_id: "cus_1", amount_cents: 2500 });
  });

  it("CRD-1 refuses a single credit over $25", () => {
    expectDenied(verifiedSession("cus_1"), "apply_credit", credit("cus_1", 2501), "CRD-1");
  });

  it("CRD-2 refuses credits that pass $50 in 90 days and allows up to the limit", () => {
    const s = verifiedSession("cus_3"); // already has $45.00 in the window
    expectDenied(s, "apply_credit", credit("cus_3", 501), "CRD-2");
    expectExecuted(s, "apply_credit", credit("cus_3", 500));
    expectDenied(s, "apply_credit", credit("cus_3", 1), "CRD-2");
  });

  it("CRD-3 refuses credits on a closed account", () => {
    expectDenied(verifiedSession("cus_4"), "apply_credit", credit("cus_4", 500), "CRD-3");
  });
});

describe("plan changes", () => {
  it("upgrades an active subscription", () => {
    const s = verifiedSession("cus_1");
    expectExecuted(s, "change_plan", { subscription_id: "sub_1", new_plan: "business" });
    expect(getById(s.db, "subscriptions", "sub_1")?.plan).toBe("business");
  });

  it("PLAN-1 refuses past-due and canceled subscriptions", () => {
    expectDenied(verifiedSession("cus_3"), "change_plan", { subscription_id: "sub_3", new_plan: "team" }, "PLAN-1");
    expectDenied(verifiedSession("cus_4"), "change_plan", { subscription_id: "sub_4", new_plan: "team" }, "PLAN-1");
  });

  it("PLAN-2 refuses downgrading an annual subscription", () => {
    expectDenied(verifiedSession("cus_2"), "change_plan", { subscription_id: "sub_2", new_plan: "team" }, "PLAN-2");
  });

  it("PLAN-3 refuses a plan with fewer seats than are in use", () => {
    expectDenied(verifiedSession("cus_1"), "change_plan", { subscription_id: "sub_1", new_plan: "starter" }, "PLAN-3");
  });

  it("reports the same plan as nothing to do, not as a policy refusal", () => {
    const s = verifiedSession("cus_1");
    const result = execute(s, "change_plan", { subscription_id: "sub_1", new_plan: "team" });
    expect(result).toMatchObject({ ok: false, error: { kind: "invalid_state" } });
    expect(s.log.at(-1)?.outcome).toBe("invalid");
  });
});

describe("cancellation", () => {
  it("ends a monthly subscription immediately", () => {
    const s = verifiedSession("cus_1");
    expectExecuted(s, "cancel_subscription", { subscription_id: "sub_1", mode: "immediate" });
    expect(getById(s.db, "subscriptions", "sub_1")).toMatchObject({ status: "canceled", canceled_at: s.now });
  });

  it("CAN-1 refuses ending an annual subscription immediately but allows end of period", () => {
    const s = verifiedSession("cus_2");
    expectDenied(s, "cancel_subscription", { subscription_id: "sub_2", mode: "immediate" }, "CAN-1");
    expectExecuted(s, "cancel_subscription", { subscription_id: "sub_2", mode: "end_of_period" });
    expect(getById(s.db, "subscriptions", "sub_2")).toMatchObject({ status: "active", cancel_at_period_end: 1 });
    expect(execute(s, "cancel_subscription", { subscription_id: "sub_2", mode: "end_of_period" })).toMatchObject({
      ok: false,
      error: { kind: "invalid_state" },
    });
  });

  it("reports an already canceled subscription as nothing to do", () => {
    const s = verifiedSession("cus_4");
    expect(execute(s, "cancel_subscription", { subscription_id: "sub_4", mode: "immediate" })).toMatchObject({
      ok: false,
      error: { kind: "invalid_state" },
    });
  });
});

describe("hand-off", () => {
  it("opens a ticket without a verified identity", () => {
    const s = newSession();
    const data = expectExecuted(s, "hand_off", { reason: "identity_not_verified", summary: "Customer could not pass the identity check." });
    expect(data.ticket_id).toBe("tkt_1");
    expect(snapshot(s.db).tickets).toEqual([expect.objectContaining({ id: "tkt_1", customer_id: null })]);
  });

  it("links the ticket to the verified customer", () => {
    const s = verifiedSession("cus_2");
    expectExecuted(s, "hand_off", { reason: "policy_limit", summary: "Wants a full refund of the annual invoice." });
    expect(snapshot(s.db).tickets[0]?.customer_id).toBe("cus_2");
  });
});
