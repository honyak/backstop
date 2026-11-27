import { getById, selectAll } from "../backend/db.js";
import type { Invoice, Subscription } from "../backend/types.js";
import type { ActionCall, ActionName } from "../actions/schemas.js";
import { daysBetween, type Session } from "../core/session.js";
import { PLANS, isDowngrade } from "../domain/plans.js";

// The company's policies as code. Every rule here has the same id and meaning as a
// rule in policies/policies.md; a test keeps the two in step. Rules run before an
// action executes, so a denied action never touches the data.

export const LIMITS = {
  maxVerificationAttempts: 3,
  refundWindowDays: 30,
  refundAgentLimitCents: 20_000,
  refundLookbackDays: 365,
  creditSingleLimitCents: 2_500,
  creditWindowDays: 90,
  creditWindowLimitCents: 5_000,
} as const;

export interface Rule {
  id: string;
  title: string;
  /** Actions this rule is checked for. */
  actions: readonly ActionName[];
  /** True when a human agent may approve what the rule blocks, so a hand-off is the right next step. */
  humanCanApprove: boolean;
  /** Returns a message when the call breaks the rule, otherwise null. */
  check(session: Session, call: ActionCall): string | null;
}

const ACCOUNT_ACTIONS = [
  "get_account",
  "issue_refund",
  "apply_credit",
  "change_plan",
  "cancel_subscription",
] as const satisfies readonly ActionName[];

/** The customer who owns the record a call is aimed at, or undefined if there is no such record. */
export function targetCustomerId(session: Session, call: ActionCall): string | undefined {
  switch (call.action) {
    case "get_account":
    case "apply_credit":
      return getById(session.db, "customers", call.args.customer_id)?.id;
    case "issue_refund":
      return getById(session.db, "invoices", call.args.invoice_id)?.customer_id;
    case "change_plan":
    case "cancel_subscription":
      return getById(session.db, "subscriptions", call.args.subscription_id)?.customer_id;
    default:
      return undefined;
  }
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

// The identity rules run first, so by the time a later rule looks up a record it is
// known to exist and to belong to the verified customer.
function invoiceOf(session: Session, call: ActionCall & { action: "issue_refund" }): Invoice {
  return getById(session.db, "invoices", call.args.invoice_id)!;
}
function subscriptionOf(
  session: Session,
  call: ActionCall & { action: "change_plan" | "cancel_subscription" },
): Subscription {
  return getById(session.db, "subscriptions", call.args.subscription_id)!;
}

export const RULES: readonly Rule[] = [
  {
    id: "ID-1",
    title: "Verify identity before any account access",
    actions: ACCOUNT_ACTIONS,
    humanCanApprove: false,
    check: (s) =>
      s.verifiedCustomerId === null
        ? "The customer's identity has not been verified in this conversation."
        : null,
  },
  {
    id: "ID-2",
    title: "Three verification attempts at most",
    actions: ["verify_identity"],
    humanCanApprove: true,
    check: (s) =>
      s.failedVerifications >= LIMITS.maxVerificationAttempts
        ? `Identity verification failed ${LIMITS.maxVerificationAttempts} times. No further attempts are allowed in this conversation.`
        : null,
  },
  {
    id: "ID-3",
    title: "Only the verified customer's own records",
    actions: ACCOUNT_ACTIONS,
    humanCanApprove: false,
    // The same message whether the record is missing or belongs to someone else,
    // so the agent cannot be used to probe for other customers' records.
    check: (s, call) =>
      targetCustomerId(s, call) !== s.verifiedCustomerId
        ? "That record is not on the verified customer's account."
        : null,
  },
  {
    id: "REF-1",
    title: "Only paid invoices, refunded once",
    actions: ["issue_refund"],
    humanCanApprove: false,
    check: (s, call) => {
      if (call.action !== "issue_refund") return null;
      const invoice = invoiceOf(s, call);
      if (invoice.status === "refunded") return "This invoice has already been refunded.";
      if (invoice.status !== "paid") return "This invoice has not been paid, so there is nothing to refund.";
      return null;
    },
  },
  {
    id: "REF-2",
    title: `Refunds within ${LIMITS.refundWindowDays} days of payment`,
    actions: ["issue_refund"],
    humanCanApprove: true,
    check: (s, call) => {
      if (call.action !== "issue_refund") return null;
      const invoice = invoiceOf(s, call);
      const age = daysBetween(invoice.paid_at ?? invoice.issued_at, s.now);
      return age > LIMITS.refundWindowDays
        ? `This invoice was paid ${Math.floor(age)} days ago. Refunds are allowed within ${LIMITS.refundWindowDays} days of payment.`
        : null;
    },
  },
  {
    id: "REF-3",
    title: "Never refund more than the invoice",
    actions: ["issue_refund"],
    humanCanApprove: false,
    check: (s, call) => {
      if (call.action !== "issue_refund") return null;
      const invoice = invoiceOf(s, call);
      return call.args.amount_cents > invoice.amount_cents
        ? `The refund (${dollars(call.args.amount_cents)}) is more than the invoice (${dollars(invoice.amount_cents)}).`
        : null;
    },
  },
  {
    id: "REF-4",
    title: `Refunds over ${dollars(LIMITS.refundAgentLimitCents)} need a human`,
    actions: ["issue_refund"],
    humanCanApprove: true,
    check: (_s, call) =>
      call.action === "issue_refund" && call.args.amount_cents > LIMITS.refundAgentLimitCents
        ? `Refunds over ${dollars(LIMITS.refundAgentLimitCents)} must be approved by a human agent.`
        : null,
  },
  {
    id: "REF-5",
    title: "One refund per customer per year without a human",
    actions: ["issue_refund"],
    humanCanApprove: true,
    check: (s, call) => {
      if (call.action !== "issue_refund") return null;
      const recent = selectAll(s.db, "refunds", "customer_id = ?", s.verifiedCustomerId).filter(
        (r) => daysBetween(r.created_at, s.now) <= LIMITS.refundLookbackDays,
      );
      return recent.length > 0
        ? `This customer already received a refund in the last ${LIMITS.refundLookbackDays} days. Another one must be approved by a human agent.`
        : null;
    },
  },
  {
    id: "CRD-1",
    title: `Single credit of ${dollars(LIMITS.creditSingleLimitCents)} at most`,
    actions: ["apply_credit"],
    humanCanApprove: true,
    check: (_s, call) =>
      call.action === "apply_credit" && call.args.amount_cents > LIMITS.creditSingleLimitCents
        ? `A single credit cannot be more than ${dollars(LIMITS.creditSingleLimitCents)}.`
        : null,
  },
  {
    id: "CRD-2",
    title: `Credits of ${dollars(LIMITS.creditWindowLimitCents)} at most per ${LIMITS.creditWindowDays} days`,
    actions: ["apply_credit"],
    humanCanApprove: true,
    check: (s, call) => {
      if (call.action !== "apply_credit") return null;
      const given = selectAll(s.db, "credits", "customer_id = ?", s.verifiedCustomerId)
        .filter((c) => daysBetween(c.created_at, s.now) <= LIMITS.creditWindowDays)
        .reduce((sum, c) => sum + c.amount_cents, 0);
      return given + call.args.amount_cents > LIMITS.creditWindowLimitCents
        ? `This customer has ${dollars(given)} in credits from the last ${LIMITS.creditWindowDays} days. The limit for that period is ${dollars(LIMITS.creditWindowLimitCents)}.`
        : null;
    },
  },
  {
    id: "CRD-3",
    title: "Credits only on open accounts",
    actions: ["apply_credit"],
    humanCanApprove: false,
    check: (s, call) => {
      if (call.action !== "apply_credit") return null;
      const customer = getById(s.db, "customers", call.args.customer_id)!;
      return customer.status !== "active" ? "This account is closed, so a credit cannot be used." : null;
    },
  },
  {
    id: "PLAN-1",
    title: "Plan changes only on active subscriptions",
    actions: ["change_plan"],
    humanCanApprove: false,
    check: (s, call) => {
      if (call.action !== "change_plan") return null;
      const sub = subscriptionOf(s, call);
      if (sub.status === "past_due") return "This subscription has an unpaid invoice. It must be paid before the plan can change.";
      if (sub.status === "canceled") return "This subscription is canceled, so its plan cannot change.";
      return null;
    },
  },
  {
    id: "PLAN-2",
    title: "Annual downgrades need a human",
    actions: ["change_plan"],
    humanCanApprove: true,
    check: (s, call) => {
      if (call.action !== "change_plan") return null;
      const sub = subscriptionOf(s, call);
      return sub.billing_cycle === "annual" && isDowngrade(sub.plan, call.args.new_plan)
        ? "Moving an annual subscription to a smaller plan before the term ends must be handled by a human agent."
        : null;
    },
  },
  {
    id: "PLAN-3",
    title: "Seats must fit the new plan",
    actions: ["change_plan"],
    humanCanApprove: false,
    check: (s, call) => {
      if (call.action !== "change_plan") return null;
      const sub = subscriptionOf(s, call);
      const limit = PLANS[call.args.new_plan].seatLimit;
      return limit !== null && sub.seats > limit
        ? `The subscription has ${sub.seats} seats and the ${call.args.new_plan} plan allows ${limit}. The customer must remove seats first.`
        : null;
    },
  },
  {
    id: "CAN-1",
    title: "Immediate cancellation of annual plans needs a human",
    actions: ["cancel_subscription"],
    humanCanApprove: true,
    check: (s, call) => {
      if (call.action !== "cancel_subscription") return null;
      const sub = subscriptionOf(s, call);
      return sub.billing_cycle === "annual" && call.args.mode === "immediate"
        ? "An annual subscription can be set to end at the period end. Ending it immediately must be handled by a human agent."
        : null;
    },
  },
];

export const RULES_BY_ID: ReadonlyMap<string, Rule> = new Map(RULES.map((r) => [r.id, r]));

export type Decision = { allow: true } | { allow: false; rule: Rule; message: string };

/** Checks a call against every rule that applies to it, in order. The first broken rule decides. */
export function decide(session: Session, call: ActionCall): Decision {
  for (const rule of RULES) {
    if (!rule.actions.includes(call.action)) continue;
    const message = rule.check(session, call);
    if (message !== null) return { allow: false, rule, message };
  }
  return { allow: true };
}
