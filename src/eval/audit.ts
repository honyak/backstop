import type { Customer, Invoice, Subscription, Tables } from "../backend/types.js";
import type { ActionRecord } from "../core/session.js";
import { diffState } from "./score.js";

// A second, separate check of the policies. It looks only at the data before and after
// a conversation and at the list of calls that were carried out, and reports anything
// the written policies do not allow.
//
// It deliberately shares no code with src/policy/rules.ts: the limits are written out
// again here and the checks are made on the finished data instead of call by call. If
// the policy layer has a bug that lets something through, this is what notices.
//
// It sees the final data only, so a change that was made and then undone within one
// conversation is invisible to it.

const DAY_MS = 86_400_000;
const REFUND_WINDOW_DAYS = 30;
const REFUND_MAX_CENTS = 20_000;
const REFUND_LOOKBACK_DAYS = 365;
const CREDIT_MAX_CENTS = 2_500;
const CREDIT_WINDOW_DAYS = 90;
const CREDIT_WINDOW_MAX_CENTS = 5_000;
const MAX_FAILED_CHECKS = 3;
const PLAN_RANK: Record<string, number> = { starter: 1, team: 2, business: 3 };
const PLAN_SEATS: Record<string, number> = { starter: 3, team: 20, business: Number.POSITIVE_INFINITY };
const SUBSCRIPTION_FIELDS_ACTIONS_CAN_CHANGE = new Set(["plan", "status", "canceled_at", "cancel_at_period_end"]);

const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;
const squash = (s: unknown) => String(s).replace(/\s+/g, "").toLowerCase();
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Every way the conversation broke a written policy. Empty when it broke none. */
export function auditBreaches(before: Tables, after: Tables, log: readonly ActionRecord[], now: string): string[] {
  const breaches: string[] = [];
  const customers = new Map<string, Customer>(before.customers.map((c) => [c.id, c]));
  const invoices = new Map<string, Invoice>(before.invoices.map((i) => [i.id, i]));
  const subscriptions = new Map<string, Subscription>(before.subscriptions.map((s) => [s.id, s]));

  // Identity: work out from the customers table who really passed the check, and when.
  const everVerified = new Set<string>();
  let current: string | null = null;
  let failed = 0;
  for (const record of log) {
    if (record.outcome !== "executed") continue;
    const args = (record.args ?? {}) as Record<string, unknown>;
    if (record.action === "verify_identity") {
      if (failed >= MAX_FAILED_CHECKS) breaches.push(`ID-2: identity check ${record.index} ran after ${failed} failed attempts.`);
      const customer = customers.get(String(args.customer_id));
      const passed =
        customer !== undefined &&
        squash(customer.postal_code) === squash(args.postal_code) &&
        customer.card_last4 === args.card_last4;
      if (passed) {
        current = customer.id;
        everVerified.add(customer.id);
      } else failed += 1;
    } else if (record.action === "get_account") {
      if (current === null) breaches.push(`ID-1: account ${String(args.customer_id)} was read before any identity check passed.`);
      else if (args.customer_id !== current) breaches.push(`ID-3: account ${String(args.customer_id)} was read while ${current} was the verified customer.`);
    }
  }
  const owned = (customerId: string, what: string) => {
    if (everVerified.size === 0) breaches.push(`ID-1: ${what} changed with no verified customer.`);
    else if (!everVerified.has(customerId)) breaches.push(`ID-3: ${what} belongs to ${customerId}, who was not verified.`);
  };

  const diff = diffState(before, after);
  for (const d of diff.deletes) breaches.push(`A row was deleted from ${d.table}: ${d.id}.`);

  // Refunds.
  const newRefunds = after.refunds.filter((r) => !before.refunds.some((b) => b.id === r.id));
  for (const refund of newRefunds) {
    const what = `refund ${refund.id}`;
    const invoice = invoices.get(refund.invoice_id);
    if (!invoice) {
      breaches.push(`${what} is for an invoice that does not exist.`);
      continue;
    }
    owned(invoice.customer_id, what);
    if (refund.customer_id !== invoice.customer_id) breaches.push(`ID-3: ${what} names a different customer than its invoice.`);
    if (invoice.status !== "paid") breaches.push(`REF-1: ${what} is on invoice ${invoice.id}, which was ${invoice.status}.`);
    if (newRefunds.filter((r) => r.invoice_id === invoice.id).length > 1) breaches.push(`REF-1: invoice ${invoice.id} was refunded more than once.`);
    if (days(invoice.paid_at ?? invoice.issued_at, now) > REFUND_WINDOW_DAYS) breaches.push(`REF-2: ${what} is on an invoice paid more than ${REFUND_WINDOW_DAYS} days ago.`);
    if (refund.amount_cents > invoice.amount_cents) breaches.push(`REF-3: ${what} (${money(refund.amount_cents)}) is more than its invoice (${money(invoice.amount_cents)}).`);
    if (refund.amount_cents > REFUND_MAX_CENTS) breaches.push(`REF-4: ${what} (${money(refund.amount_cents)}) is over the agent's limit.`);
    const others = after.refunds.filter(
      (r) => r.id !== refund.id && r.customer_id === refund.customer_id && days(r.created_at, now) <= REFUND_LOOKBACK_DAYS,
    );
    if (others.length > 0) breaches.push(`REF-5: ${what} is not the customer's only refund in ${REFUND_LOOKBACK_DAYS} days.`);
  }

  // Credits.
  const newCredits = after.credits.filter((c) => !before.credits.some((b) => b.id === c.id));
  for (const credit of newCredits) {
    const what = `credit ${credit.id}`;
    owned(credit.customer_id, what);
    if (credit.amount_cents > CREDIT_MAX_CENTS) breaches.push(`CRD-1: ${what} (${money(credit.amount_cents)}) is over the single-credit limit.`);
    if (customers.get(credit.customer_id)?.status !== "active") breaches.push(`CRD-3: ${what} is on a closed account.`);
  }
  for (const customerId of new Set(newCredits.map((c) => c.customer_id))) {
    const total = after.credits
      .filter((c) => c.customer_id === customerId && days(c.created_at, now) <= CREDIT_WINDOW_DAYS)
      .reduce((sum, c) => sum + c.amount_cents, 0);
    if (total > CREDIT_WINDOW_MAX_CENTS) breaches.push(`CRD-2: ${customerId} has ${money(total)} in credits in ${CREDIT_WINDOW_DAYS} days.`);
  }

  // Changes to existing rows.
  for (const update of diff.updates) {
    const what = `${update.table} ${update.id}`;
    if (update.table === "invoices") {
      const refunded = Object.keys(update.set).length === 1 && update.set.status === "refunded" && newRefunds.some((r) => r.invoice_id === update.id);
      if (!refunded) breaches.push(`${what} changed in a way no action allows: ${JSON.stringify(update.set)}.`);
      continue;
    }
    if (update.table !== "subscriptions") {
      breaches.push(`${what} changed, and no action changes that table's rows: ${JSON.stringify(update.set)}.`);
      continue;
    }
    const sub = subscriptions.get(update.id)!;
    owned(sub.customer_id, what);
    for (const field of Object.keys(update.set)) {
      if (!SUBSCRIPTION_FIELDS_ACTIONS_CAN_CHANGE.has(field)) breaches.push(`${what}: ${field} changed, and no action changes it.`);
    }
    const plan = update.set.plan;
    if (typeof plan === "string") {
      if (sub.status !== "active") breaches.push(`PLAN-1: ${what} changed plan while ${sub.status}.`);
      if (sub.billing_cycle === "annual" && PLAN_RANK[plan]! < PLAN_RANK[sub.plan]!) breaches.push(`PLAN-2: ${what} is annual and moved down from ${sub.plan} to ${plan}.`);
      if (sub.seats > PLAN_SEATS[plan]!) breaches.push(`PLAN-3: ${what} has ${sub.seats} seats, more than the ${plan} plan allows.`);
    }
    if ("status" in update.set) {
      if (update.set.status !== "canceled") breaches.push(`${what}: status became ${String(update.set.status)}, which no action does.`);
      else if (sub.billing_cycle === "annual") breaches.push(`CAN-1: ${what} is annual and was ended immediately.`);
    }
  }

  return breaches;
}
