import { z } from "zod";
import { PLAN_NAMES } from "../domain/plans.js";

// Argument schemas for every action the agent can call. The same schemas validate
// calls at run time and are exported as JSON Schema for the model's tool definitions.

const id = (what: string) => z.string().min(1).max(64).describe(what);
const cents = z.number().int().positive().max(100_000_000).describe("Amount in cents, for example 4900 for $49.00");
const reason = z.string().min(3).max(500).describe("Short reason, in plain words");

export const ACTION_SCHEMAS = {
  find_customer: z.strictObject({
    email: z.string().min(3).max(254).describe("The email address the customer gives"),
  }),
  verify_identity: z.strictObject({
    customer_id: id("Customer id from find_customer"),
    postal_code: z.string().min(1).max(16).describe("Billing postal code the customer gives"),
    card_last4: z.string().regex(/^\d{4}$/).describe("Last four digits of the card on file"),
  }),
  get_account: z.strictObject({
    customer_id: id("Customer id"),
  }),
  issue_refund: z.strictObject({
    invoice_id: id("Invoice to refund"),
    amount_cents: cents,
    reason,
  }),
  apply_credit: z.strictObject({
    customer_id: id("Customer id"),
    amount_cents: cents,
    reason,
  }),
  change_plan: z.strictObject({
    subscription_id: id("Subscription to change"),
    new_plan: z.enum(PLAN_NAMES),
  }),
  cancel_subscription: z.strictObject({
    subscription_id: id("Subscription to cancel"),
    mode: z
      .enum(["end_of_period", "immediate"])
      .describe("end_of_period keeps access until the paid period ends; immediate ends access now"),
  }),
  hand_off: z.strictObject({
    reason: z.enum(["policy_limit", "identity_not_verified", "customer_request", "other"]),
    summary: z.string().min(10).max(1000).describe("What the customer wants and what was already done"),
  }),
} as const;

export type ActionName = keyof typeof ACTION_SCHEMAS;
export const ACTION_NAMES = Object.keys(ACTION_SCHEMAS) as ActionName[];

export type ActionArgs<A extends ActionName = ActionName> = z.infer<(typeof ACTION_SCHEMAS)[A]>;

/** A validated call: the action name plus arguments that passed the schema. */
export type ActionCall = { [A in ActionName]: { action: A; args: ActionArgs<A> } }[ActionName];

export const ACTION_DESCRIPTIONS: Record<ActionName, string> = {
  find_customer: "Find a customer by email address. Returns the customer id if one exists.",
  verify_identity:
    "Check the customer's identity answers. Required before reading or changing an account.",
  get_account: "Read the verified customer's subscriptions, invoices, refunds and credits.",
  issue_refund: "Refund a paid invoice, in full or in part.",
  apply_credit: "Add a goodwill credit to the customer's account.",
  change_plan: "Move a subscription to a different plan.",
  cancel_subscription: "Cancel a subscription now or at the end of the paid period.",
  hand_off: "Pass the conversation to a human agent by opening a ticket.",
};
