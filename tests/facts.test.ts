import { describe, expect, it } from "vitest";
import { accountFacts, withAccountFacts } from "../src/agent/facts.js";
import type { ActionResult } from "../src/core/session.js";
import { NOW, shiftDays } from "./fixtures.js";

// The v3 agent is told to trust these numbers instead of working them out, so a wrong
// number here would show up as refused calls. The windows must match the rules'
// (inclusive, measured in exact time) and only paid invoices may appear.

const invoice = (id: string, status: string, paidDaysAgo: number | null) => ({
  id,
  status,
  paid_at: paidDaysAgo === null ? null : shiftDays(NOW, -paidDaysAgo),
});
const ONE_MS_IN_DAYS = 1 / 86_400_000;

describe("accountFacts", () => {
  it("lists days since payment for paid invoices only, to two decimals", () => {
    const facts = accountFacts({
      today: NOW,
      invoices: [
        invoice("inv_paid", "paid", 10.25),
        invoice("inv_hours", "paid", 1 / 24),
        invoice("inv_open", "open", null),
        invoice("inv_refunded", "refunded", 3),
        invoice("inv_paid_no_date", "paid", null),
      ],
      refunds: [],
      credits: [],
    });
    expect(facts.days_since_paid).toEqual({ inv_paid: 10.25, inv_hours: 0.04 });
  });

  it("counts a refund exactly 365 days old and not one a millisecond older", () => {
    const refunds = [{ created_at: shiftDays(NOW, -365) }, { created_at: shiftDays(NOW, -(365 + ONE_MS_IN_DAYS)) }, { created_at: NOW }];
    expect(accountFacts({ today: NOW, invoices: [], refunds, credits: [] }).refunds_in_last_365_days).toBe(2);
  });

  it("sums credits exactly 90 days old and not ones a millisecond older, in cents", () => {
    const credits = [
      { amount_cents: 2500, created_at: shiftDays(NOW, -90) },
      { amount_cents: 1, created_at: shiftDays(NOW, -(90 + ONE_MS_IN_DAYS)) },
      { amount_cents: 1999, created_at: shiftDays(NOW, -0.5) },
    ];
    expect(accountFacts({ today: NOW, invoices: [], refunds: [], credits }).credits_in_last_90_days_cents).toBe(4499);
  });
});

describe("withAccountFacts", () => {
  it("adds facts to an account read without changing the result the log keeps", () => {
    const result: ActionResult = {
      ok: true,
      data: { today: NOW, invoices: [invoice("inv_1", "paid", 2)], refunds: [], credits: [] },
    };
    const original = structuredClone(result);
    const shown = withAccountFacts("get_account", result) as { data: { facts: unknown } };
    expect(shown.data.facts).toEqual({ days_since_paid: { inv_1: 2 }, refunds_in_last_365_days: 0, credits_in_last_90_days_cents: 0 });
    expect(result).toEqual(original);
  });
});
