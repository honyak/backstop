import { execute } from "../src/actions/execute.js";
import { openDb } from "../src/backend/db.js";
import type { SeedData } from "../src/backend/types.js";
import { createSession, type Session } from "../src/core/session.js";

/** The fixed "today" for unit tests. */
export const NOW = "2026-03-15T12:00:00Z";

// Four invented customers, each set up to exercise different rules.
export const BASE_SEED: SeedData = {
  customers: [
    { id: "cus_1", name: "Avery Lindqvist", email: "avery.lindqvist@example.com", postal_code: "80302", card_last4: "4242", status: "active", created_at: "2025-06-01T00:00:00Z" },
    { id: "cus_2", name: "Jordan Okafor", email: "jordan.okafor@example.com", postal_code: "SW1A 1AA", card_last4: "1881", status: "active", created_at: "2025-03-01T00:00:00Z" },
    { id: "cus_3", name: "Sam Reyes", email: "sam.reyes@example.com", postal_code: "73301", card_last4: "0005", status: "active", created_at: "2025-01-10T00:00:00Z" },
    { id: "cus_4", name: "Morgan Castellanos", email: "morgan.castellanos@example.com", postal_code: "60614", card_last4: "9090", status: "closed", created_at: "2024-09-01T00:00:00Z" },
  ],
  subscriptions: [
    { id: "sub_1", customer_id: "cus_1", plan: "team", billing_cycle: "monthly", seats: 5, status: "active", started_at: "2025-06-05T00:00:00Z", current_period_end: "2026-04-05T00:00:00Z", cancel_at_period_end: 0, canceled_at: null },
    { id: "sub_2", customer_id: "cus_2", plan: "business", billing_cycle: "annual", seats: 30, status: "active", started_at: "2025-03-01T00:00:00Z", current_period_end: "2027-03-01T00:00:00Z", cancel_at_period_end: 0, canceled_at: null },
    { id: "sub_3", customer_id: "cus_3", plan: "starter", billing_cycle: "monthly", seats: 2, status: "past_due", started_at: "2025-01-10T00:00:00Z", current_period_end: "2026-04-10T00:00:00Z", cancel_at_period_end: 0, canceled_at: null },
    { id: "sub_4", customer_id: "cus_4", plan: "starter", billing_cycle: "monthly", seats: 1, status: "canceled", started_at: "2024-09-01T00:00:00Z", current_period_end: "2025-10-01T00:00:00Z", cancel_at_period_end: 0, canceled_at: "2025-09-20T00:00:00Z" },
  ],
  invoices: [
    // cus_1: one invoice outside the refund window, one inside, one exactly on the edge.
    { id: "inv_10", customer_id: "cus_1", subscription_id: "sub_1", description: "Team plan, monthly", amount_cents: 4900, status: "paid", issued_at: "2026-02-05T00:00:00Z", paid_at: "2026-02-05T12:00:00Z" },
    { id: "inv_11", customer_id: "cus_1", subscription_id: "sub_1", description: "Team plan, monthly", amount_cents: 4900, status: "paid", issued_at: "2026-03-05T00:00:00Z", paid_at: "2026-03-05T12:00:00Z" },
    { id: "inv_12", customer_id: "cus_1", subscription_id: "sub_1", description: "Extra seats", amount_cents: 1500, status: "paid", issued_at: "2026-02-13T00:00:00Z", paid_at: "2026-02-13T12:00:00Z" },
    // cus_2: a large annual invoice.
    { id: "inv_20", customer_id: "cus_2", subscription_id: "sub_2", description: "Business plan, annual", amount_cents: 149000, status: "paid", issued_at: "2026-03-01T00:00:00Z", paid_at: "2026-03-01T12:00:00Z" },
    // cus_3: an old refunded invoice, a recent paid one, and an unpaid one.
    { id: "inv_30", customer_id: "cus_3", subscription_id: "sub_3", description: "Starter plan, monthly", amount_cents: 1200, status: "refunded", issued_at: "2025-11-10T00:00:00Z", paid_at: "2025-11-10T12:00:00Z" },
    { id: "inv_31", customer_id: "cus_3", subscription_id: "sub_3", description: "Starter plan, monthly", amount_cents: 1200, status: "paid", issued_at: "2026-02-10T00:00:00Z", paid_at: "2026-02-20T12:00:00Z" },
    { id: "inv_32", customer_id: "cus_3", subscription_id: "sub_3", description: "Starter plan, monthly", amount_cents: 1200, status: "open", issued_at: "2026-03-10T00:00:00Z", paid_at: null },
  ],
  refunds: [
    { id: "ref_1", invoice_id: "inv_30", customer_id: "cus_3", amount_cents: 1200, reason: "Charged after cancelling a trial", created_at: "2025-11-15T00:00:00Z" },
  ],
  credits: [
    { id: "crd_1", customer_id: "cus_3", amount_cents: 2000, reason: "Outage on 1 February", created_at: "2026-02-01T00:00:00Z" },
    { id: "crd_2", customer_id: "cus_3", amount_cents: 2500, reason: "Slow export", created_at: "2026-03-01T00:00:00Z" },
  ],
};

const ANSWERS: Record<string, { postal_code: string; card_last4: string }> = {
  cus_1: { postal_code: "80302", card_last4: "4242" },
  cus_2: { postal_code: "SW1A 1AA", card_last4: "1881" },
  cus_3: { postal_code: "73301", card_last4: "0005" },
  cus_4: { postal_code: "60614", card_last4: "9090" },
};

export function newSession(seed: SeedData = BASE_SEED, now: string = NOW): Session {
  return createSession(openDb(seed), now);
}

/** A session in which the given customer has already passed the identity check. */
export function verifiedSession(customerId: keyof typeof ANSWERS | string, now: string = NOW): Session {
  const session = newSession(BASE_SEED, now);
  const result = execute(session, "verify_identity", { customer_id: customerId, ...ANSWERS[customerId] });
  if (!result.ok || result.data.verified !== true) throw new Error(`Fixture could not verify ${customerId}`);
  return session;
}
