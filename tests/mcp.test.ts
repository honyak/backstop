import { describe, expect, it } from "vitest";
import { execute } from "../src/actions/execute.js";
import { openConversation } from "../src/mcp/conversation.js";
import { BASE_SEED, NOW } from "./fixtures.js";

describe("openConversation", () => {
  it("rebuilds a conversation from its saved action log", () => {
    const first = openConversation(BASE_SEED, NOW);
    const calls: [string, Record<string, unknown>][] = [
      ["verify_identity", { customer_id: "cus_1", postal_code: "80302", card_last4: "0000" }],
      ["get_account", { customer_id: "cus_1" }], // refused: not verified yet
      ["verify_identity", { customer_id: "cus_1", postal_code: "80302", card_last4: "4242" }],
      ["issue_refund", { invoice_id: "inv_11", amount_cents: 4900, reason: "Customer request" }],
      ["hand_off", { reason: "other", summary: "Wants a call back about seats" }],
    ];
    for (const [action, args] of calls) execute(first.session, action, args);
    const saved = JSON.parse(JSON.stringify(first.saved())) as ReturnType<typeof first.saved>;

    const second = openConversation(BASE_SEED, NOW, saved);
    expect(second.saved()).toEqual(saved);
    expect(second.session.verifiedCustomerId).toBe("cus_1");
    expect(second.session.failedVerifications).toBe(1);

    // The rebuilt conversation carries on under the same rules: a second refund is refused.
    const again = execute(second.session, "issue_refund", { invoice_id: "inv_12", amount_cents: 1500, reason: "Customer request" });
    expect(again).toMatchObject({ ok: false, error: { rule_id: "REF-5" } });
    expect(second.saved().log).toHaveLength(calls.length + 1);
  });
});
