// Plan catalog for the invented company. Money is always integer cents.

export const PLAN_NAMES = ["starter", "team", "business"] as const;
export type PlanName = (typeof PLAN_NAMES)[number];

export const BILLING_CYCLES = ["monthly", "annual"] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export interface Plan {
  name: PlanName;
  /** Higher rank is a bigger plan. Used to tell upgrades from downgrades. */
  rank: number;
  monthlyCents: number;
  annualCents: number;
  /** Maximum seats, or null for no limit. */
  seatLimit: number | null;
}

export const PLANS: Record<PlanName, Plan> = {
  starter: { name: "starter", rank: 1, monthlyCents: 1200, annualCents: 12000, seatLimit: 3 },
  team: { name: "team", rank: 2, monthlyCents: 4900, annualCents: 49000, seatLimit: 20 },
  business: { name: "business", rank: 3, monthlyCents: 14900, annualCents: 149000, seatLimit: null },
};

export function isDowngrade(from: PlanName, to: PlanName): boolean {
  return PLANS[to].rank < PLANS[from].rank;
}
