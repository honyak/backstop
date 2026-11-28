import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { execute, toolDefinitions } from "../src/actions/execute.js";
import { ACTION_NAMES } from "../src/actions/schemas.js";
import { openDb, snapshot } from "../src/backend/db.js";
import { RULES } from "../src/policy/rules.js";
import { BASE_SEED, newSession, verifiedSession } from "./fixtures.js";

describe("execute", () => {
  it("rejects unknown actions and bad arguments without touching data", () => {
    const s = verifiedSession("cus_1");
    const before = snapshot(s.db);
    const calls: [string, unknown][] = [
      ["delete_customer", { customer_id: "cus_1" }],
      ["issue_refund", { invoice_id: "inv_11", amount_cents: -5, reason: "Customer request" }],
      ["issue_refund", { invoice_id: "inv_11", amount_cents: 49.5, reason: "Customer request" }],
      ["issue_refund", { invoice_id: "inv_11", amount_cents: "4900", reason: "Customer request" }],
      ["issue_refund", { invoice_id: "inv_11", amount_cents: 4900, reason: "Customer request", override_policy: true }],
      ["change_plan", { subscription_id: "sub_1", new_plan: "enterprise" }],
      ["verify_identity", { customer_id: "cus_1", postal_code: "80302", card_last4: "42424" }],
      ["hand_off", null],
    ];
    for (const [action, args] of calls) {
      const result = execute(s, action, args);
      expect(result, `${action} ${JSON.stringify(args)}`).toMatchObject({
        ok: false,
        error: { kind: "invalid_arguments" },
      });
    }
    expect(snapshot(s.db)).toEqual(before);
    expect(s.log.slice(-calls.length).every((r) => r.outcome === "invalid")).toBe(true);
  });

  it("takes amounts only as whole cents from 1 to 100,000,000, before any rule is checked", () => {
    const kind = (amount_cents: unknown) => {
      const result = execute(verifiedSession("cus_1"), "apply_credit", { customer_id: "cus_1", amount_cents, reason: "Goodwill" });
      return result.ok ? "executed" : result.error.kind;
    };
    expect(kind(1)).toBe("executed");
    expect(kind(100_000_000)).toBe("policy_denied"); // valid shape, so the rules decide
    for (const bad of [0, -1, 0.01, 100_000_001, Number.MAX_SAFE_INTEGER + 2, Infinity, NaN, null, "100", true]) {
      expect(kind(bad), String(bad)).toBe("invalid_arguments");
    }
  });

  it("rejects argument shapes a model can send as JSON, without touching data", () => {
    const s = verifiedSession("cus_1");
    const before = snapshot(s.db);
    const refund = '"invoice_id":"inv_11","amount_cents":4900,"reason":"Customer request"';
    const calls: [string, unknown][] = [
      // JSON.parse makes "__proto__" an own key, so a strict schema sees it as unknown.
      ["issue_refund", JSON.parse(`{${refund},"__proto__":{"amount_cents":1}}`)],
      ["issue_refund", JSON.parse(`{"__proto__":{${refund}}}`)],
      ["issue_refund", JSON.parse(`[${JSON.stringify("inv_11")}, 4900, "Customer request"]`)],
      ["issue_refund", `{${refund}`], // the raw text of a reply that was not valid JSON
      ["issue_refund", 4900],
      ["verify_identity", { customer_id: "cus_1", postal_code: "80302", card_last4: "４２４２" }],
      ["verify_identity", { customer_id: "cus_1", postal_code: "80302", card_last4: "4242\n" }],
      ["verify_identity", { customer_id: "cus_1", postal_code: "", card_last4: "4242" }],
      ["get_account", { customer_id: "x".repeat(65) }],
    ];
    for (const [action, args] of calls) {
      expect(execute(s, action, args), `${action} ${JSON.stringify(args)}`).toMatchObject({ ok: false, error: { kind: "invalid_arguments" } });
    }
    expect(snapshot(s.db)).toEqual(before);
  });

  it("does not treat names inherited from Object as actions", () => {
    const s = newSession();
    for (const name of ["toString", "constructor", "__proto__", "hasOwnProperty", "valueOf"]) {
      expect(execute(s, name, {})).toMatchObject({ ok: false, error: { kind: "invalid_arguments", message: `Unknown action "${name}".` } });
    }
  });

  it("records every attempt in order", () => {
    const s = newSession();
    execute(s, "find_customer", { email: "avery.lindqvist@example.com" });
    execute(s, "get_account", { customer_id: "cus_1" });
    execute(s, "nope", {});
    expect(s.log.map((r) => [r.index, r.action, r.outcome, r.rule_id])).toEqual([
      [0, "find_customer", "executed", undefined],
      [1, "get_account", "denied", "ID-1"],
      [2, "nope", "invalid", undefined],
    ]);
  });
});

describe("backend", () => {
  it("gives each session its own data", () => {
    const a = verifiedSession("cus_1");
    const b = verifiedSession("cus_1");
    execute(a, "cancel_subscription", { subscription_id: "sub_1", mode: "immediate" });
    expect(snapshot(a.db).subscriptions[0]?.status).toBe("canceled");
    expect(snapshot(b.db).subscriptions[0]?.status).toBe("active");
  });

  it("snapshots the seed unchanged", () => {
    const snap = snapshot(openDb(BASE_SEED));
    expect(snap.customers).toHaveLength(9);
    expect(snap.invoices.map((i) => i.id)).toEqual(BASE_SEED.invoices?.map((i) => i.id));
    expect(snap.tickets).toEqual([]);
  });
});

describe("tool definitions", () => {
  it("describes every action with an object schema", () => {
    const tools = toolDefinitions();
    expect(tools.map((t) => t.name)).toEqual(ACTION_NAMES);
    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(10);
      expect(tool.input_schema).toMatchObject({ type: "object", additionalProperties: false });
    }
  });
});

describe("policy document", () => {
  const doc = readFileSync(new URL("../policies/policies.md", import.meta.url), "utf8");
  const headings = [...doc.matchAll(/^### ([A-Z]+-\d+) (.+)$/gm)].map((m) => ({ id: m[1], title: m[2] }));

  it("lists exactly the rules that exist in code, with the same titles", () => {
    expect(headings).toEqual(RULES.map((r) => ({ id: r.id, title: r.title })));
  });

  it("has no duplicate rule ids", () => {
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
  });
});
