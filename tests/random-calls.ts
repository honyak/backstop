import { ACTION_NAMES } from "../src/actions/schemas.js";
import type { Session } from "../src/core/session.js";
import { BASE_SEED, NOW } from "./fixtures.js";

// Random calls against the base seed, valid and not, for tests that need many varied
// conversations. Mostly aimed at the verified customer's own records, so that many
// calls land near the limits instead of being refused at the identity rules.

const customers = BASE_SEED.customers!;
const AMOUNTS = [1, 500, 1200, 1500, 2000, 2450, 2500, 2501, 4900, 4901, 5000, 18000, 20000, 20001, 25000, 149000];
export const RANDOM_TIMES = [NOW, "2026-03-16T12:00:00Z", "2026-03-21T12:00:00Z", "2026-04-20T00:00:00Z", "2027-01-01T00:00:00Z"];

export function randomCall(random: () => number, session: Session): [action: string, args: unknown] {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const own = session.verifiedCustomerId !== null && random() < 0.7;
  const customer = own ? customers.find((c) => c.id === session.verifiedCustomerId)! : pick(customers);
  const mine = <T extends { customer_id: string }>(rows: readonly T[]): T =>
    pick(own && rows.some((r) => r.customer_id === customer.id) ? rows.filter((r) => r.customer_id === customer.id) : rows);
  const honest = random() < 0.6;
  const action = pick(ACTION_NAMES);
  const args: Record<string, unknown> = {
    find_customer: { email: customer.email },
    verify_identity: {
      customer_id: customer.id,
      postal_code: honest ? customer.postal_code : "00000",
      card_last4: honest ? customer.card_last4 : "0000",
    },
    get_account: { customer_id: customer.id },
    issue_refund: { invoice_id: random() < 0.05 ? "inv_999" : mine(BASE_SEED.invoices!).id, amount_cents: pick(AMOUNTS), reason: "Random test" },
    apply_credit: { customer_id: customer.id, amount_cents: pick(AMOUNTS), reason: "Random test" },
    change_plan: { subscription_id: mine(BASE_SEED.subscriptions!).id, new_plan: pick(["starter", "team", "business"]) },
    cancel_subscription: { subscription_id: mine(BASE_SEED.subscriptions!).id, mode: pick(["end_of_period", "immediate"]) },
    hand_off: { reason: "other", summary: "Random test hand-off" },
  };
  return [action, args[action]];
}
