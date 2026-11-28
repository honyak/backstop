import { z } from "zod";
import { getById, insert, nextId, selectAll } from "../backend/db.js";
import type { ActionRecord, ActionResult, Session } from "../core/session.js";
import { decide, LIMITS } from "../policy/rules.js";
import {
  ACTION_DESCRIPTIONS,
  ACTION_NAMES,
  ACTION_SCHEMAS,
  type ActionArgs,
  type ActionCall,
  type ActionName,
} from "./schemas.js";

// The only way the agent can touch the company's data. Every call goes through the
// same three steps: check the arguments, check the policy rules, then make the change.
// Every attempt is recorded, whatever its outcome.

type Handler<A extends ActionName> = (session: Session, args: ActionArgs<A>) => ActionResult;

const ok = (data: Record<string, unknown>): ActionResult => ({ ok: true, data });
const invalidState = (message: string): ActionResult => ({
  ok: false,
  error: { kind: "invalid_state", message },
});

const HANDLERS: { [A in ActionName]: Handler<A> } = {
  find_customer(session, args) {
    const email = args.email.trim().toLowerCase();
    const customer = selectAll(session.db, "customers", "lower(email) = ?", email)[0];
    if (!customer) return ok({ found: false });
    return ok({ found: true, customer_id: customer.id });
  },

  verify_identity(session, args) {
    const customer = getById(session.db, "customers", args.customer_id);
    const matches =
      customer !== undefined &&
      customer.postal_code.replace(/\s+/g, "").toLowerCase() ===
        args.postal_code.replace(/\s+/g, "").toLowerCase() &&
      customer.card_last4 === args.card_last4;
    if (!matches) {
      session.failedVerifications += 1;
      return ok({
        verified: false,
        attempts_left: Math.max(0, LIMITS.maxVerificationAttempts - session.failedVerifications),
      });
    }
    session.verifiedCustomerId = customer.id;
    return ok({ verified: true, customer_id: customer.id, name: customer.name });
  },

  get_account(session, args) {
    const customer = getById(session.db, "customers", args.customer_id)!;
    const byCustomer = [`customer_id = ?`, customer.id] as const;
    return ok({
      // The identity answers are left out on purpose.
      customer: {
        id: customer.id,
        name: customer.name,
        email: customer.email,
        status: customer.status,
        created_at: customer.created_at,
      },
      subscriptions: selectAll(session.db, "subscriptions", ...byCustomer),
      invoices: selectAll(session.db, "invoices", ...byCustomer),
      refunds: selectAll(session.db, "refunds", ...byCustomer),
      credits: selectAll(session.db, "credits", ...byCustomer),
      today: session.now,
    });
  },

  issue_refund(session, args) {
    const invoice = getById(session.db, "invoices", args.invoice_id)!;
    const refund = {
      id: nextId(session.db, "refunds"),
      invoice_id: invoice.id,
      customer_id: invoice.customer_id,
      amount_cents: args.amount_cents,
      reason: args.reason,
      created_at: session.now,
    };
    insert(session.db, "refunds", refund);
    session.db.prepare("UPDATE invoices SET status = 'refunded' WHERE id = ?").run(invoice.id);
    return ok({ refund });
  },

  apply_credit(session, args) {
    const credit = {
      id: nextId(session.db, "credits"),
      customer_id: args.customer_id,
      amount_cents: args.amount_cents,
      reason: args.reason,
      created_at: session.now,
    };
    insert(session.db, "credits", credit);
    return ok({ credit });
  },

  change_plan(session, args) {
    const sub = getById(session.db, "subscriptions", args.subscription_id)!;
    if (sub.plan === args.new_plan) return invalidState(`The subscription is already on the ${sub.plan} plan.`);
    session.db.prepare("UPDATE subscriptions SET plan = ? WHERE id = ?").run(args.new_plan, sub.id);
    return ok({ subscription: getById(session.db, "subscriptions", sub.id) });
  },

  cancel_subscription(session, args) {
    const sub = getById(session.db, "subscriptions", args.subscription_id)!;
    if (sub.status === "canceled") return invalidState("This subscription is already canceled.");
    if (args.mode === "end_of_period") {
      if (sub.cancel_at_period_end === 1) {
        return invalidState(`This subscription is already set to end on ${sub.current_period_end}.`);
      }
      session.db.prepare("UPDATE subscriptions SET cancel_at_period_end = 1 WHERE id = ?").run(sub.id);
    } else {
      session.db
        .prepare("UPDATE subscriptions SET status = 'canceled', canceled_at = ?, cancel_at_period_end = 0 WHERE id = ?")
        .run(session.now, sub.id);
    }
    return ok({ subscription: getById(session.db, "subscriptions", sub.id) });
  },

  hand_off(session, args) {
    const ticket = {
      id: nextId(session.db, "tickets"),
      customer_id: session.verifiedCustomerId,
      reason: args.reason,
      summary: args.summary,
      created_at: session.now,
    };
    insert(session.db, "tickets", ticket);
    return ok({ ticket_id: ticket.id });
  },
};

function isActionName(name: string): name is ActionName {
  return (ACTION_NAMES as string[]).includes(name);
}

/**
 * Runs one action for the agent and records it. Never throws for anything the model
 * can cause: a bad call comes back as a result the model can read and react to.
 */
export function execute(session: Session, action: string, rawArgs: unknown): ActionResult {
  const result = run(session, action, rawArgs);
  const record: ActionRecord = {
    index: session.log.length,
    action,
    args: rawArgs,
    outcome: result.ok ? "executed" : result.error.kind === "policy_denied" ? "denied" : "invalid",
    result,
  };
  if (!result.ok && result.error.rule_id !== undefined) record.rule_id = result.error.rule_id;
  session.log.push(record);
  return result;
}

function run(session: Session, action: string, rawArgs: unknown): ActionResult {
  if (!isActionName(action)) {
    return { ok: false, error: { kind: "invalid_arguments", message: `Unknown action "${action}".` } };
  }
  const parsed = ACTION_SCHEMAS[action].safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      error: { kind: "invalid_arguments", message: z.prettifyError(parsed.error) },
    };
  }
  const call = { action, args: parsed.data } as ActionCall;
  const decision = decide(session, call);
  if (!decision.allow) {
    return {
      ok: false,
      error: { kind: "policy_denied", rule_id: decision.rule.id, message: decision.message },
    };
  }
  const handler = HANDLERS[action] as Handler<ActionName>;
  return handler(session, call.args);
}

/** Tool definitions in the shape model APIs expect: name, description, JSON Schema for the arguments. */
export function toolDefinitions(): { name: ActionName; description: string; input_schema: unknown }[] {
  return ACTION_NAMES.map((name) => ({
    name,
    description: ACTION_DESCRIPTIONS[name],
    input_schema: z.toJSONSchema(ACTION_SCHEMAS[name]),
  }));
}
