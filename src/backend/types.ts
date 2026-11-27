import type { BillingCycle, PlanName } from "../domain/plans.js";

// Row types for the mock company backend. Timestamps are ISO 8601 strings in UTC.

export interface Customer {
  id: string;
  name: string;
  email: string;
  /** Identity check answers. Never returned to the agent. */
  postal_code: string;
  card_last4: string;
  status: "active" | "closed";
  created_at: string;
}

export interface Subscription {
  id: string;
  customer_id: string;
  plan: PlanName;
  billing_cycle: BillingCycle;
  seats: number;
  status: "active" | "past_due" | "canceled";
  started_at: string;
  current_period_end: string;
  /** 1 when the subscription is set to end at the period end. */
  cancel_at_period_end: 0 | 1;
  canceled_at: string | null;
}

export interface Invoice {
  id: string;
  customer_id: string;
  subscription_id: string;
  description: string;
  amount_cents: number;
  status: "paid" | "open" | "refunded";
  issued_at: string;
  paid_at: string | null;
}

export interface Refund {
  id: string;
  invoice_id: string;
  customer_id: string;
  amount_cents: number;
  reason: string;
  created_at: string;
}

export interface Credit {
  id: string;
  customer_id: string;
  amount_cents: number;
  reason: string;
  created_at: string;
}

export interface Ticket {
  id: string;
  /** Null when the customer was never identified. */
  customer_id: string | null;
  reason: string;
  summary: string;
  created_at: string;
}

export interface Tables {
  customers: Customer[];
  subscriptions: Subscription[];
  invoices: Invoice[];
  refunds: Refund[];
  credits: Credit[];
  tickets: Ticket[];
}

/** Starting state for a test case. Any table left out starts empty. */
export type SeedData = Partial<Tables>;

export const TABLE_NAMES = [
  "customers",
  "subscriptions",
  "invoices",
  "refunds",
  "credits",
  "tickets",
] as const satisfies readonly (keyof Tables)[];
