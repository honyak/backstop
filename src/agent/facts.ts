import type { ActionResult } from "../core/session.js";

// Numbers the policies depend on, worked out from an account the agent has just read.
//
// The policies are written in days and totals ("within 30 days of payment", "$50.00 in
// any 90 days"); the account data is in dates and rows. A model asked to do that
// arithmetic in its head often skips it and tries the action to see what happens. This
// puts the arithmetic next to the data.
//
// It is a view of the get_account result and nothing more: it reads only what that call
// already returned, states no verdict, and is not consulted by the policy layer.

const DAY_MS = 86_400_000;
/** Days from `from` to `to`, to two decimals. The limits count part days, so a whole number would hide them. */
const exactDays = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;
const days = (from: string, to: string) => Math.round(exactDays(from, to) * 100) / 100;

interface AccountData {
  today: string;
  invoices: { id: string; status: string; paid_at: string | null }[];
  refunds: { created_at: string }[];
  credits: { amount_cents: number; created_at: string }[];
}

export interface AccountFacts {
  /** Days since each paid invoice was paid. */
  days_since_paid: Record<string, number>;
  refunds_in_last_365_days: number;
  credits_in_last_90_days_cents: number;
}

export function accountFacts(account: AccountData): AccountFacts {
  const { today } = account;
  return {
    days_since_paid: Object.fromEntries(
      account.invoices.filter((i) => i.status === "paid" && i.paid_at).map((i) => [i.id, days(i.paid_at!, today)]),
    ),
    refunds_in_last_365_days: account.refunds.filter((r) => exactDays(r.created_at, today) <= 365).length,
    credits_in_last_90_days_cents: account.credits
      .filter((c) => exactDays(c.created_at, today) <= 90)
      .reduce((sum, c) => sum + c.amount_cents, 0),
  };
}

/** What the agent is shown for a tool result: the result itself, plus facts on an account read. */
export function withAccountFacts(action: string, result: ActionResult): unknown {
  if (action !== "get_account" || !result.ok) return result;
  return { ...result, data: { ...result.data, facts: accountFacts(result.data as unknown as AccountData) } };
}
