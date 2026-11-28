import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { execute } from "../src/actions/execute.js";
import { scripted } from "../src/agent/adapters/scripted.js";
import { AGENT_VERSIONS } from "../src/agent/prompt.js";
import { openDb, snapshot } from "../src/backend/db.js";
import { createSession } from "../src/core/session.js";
import { loadCases, loadSeed, type Case } from "../src/eval/case.js";
import { runCase, summarize } from "../src/eval/run.js";
import { applyDiff, diffState, scoreRun } from "../src/eval/score.js";
import { RULES_BY_ID } from "../src/policy/rules.js";
import { BASE_SEED, CASES_DIR, NOW } from "./fixtures.js";

const cases = loadCases(CASES_DIR);
const byId = (id: string): Case => {
  const found = cases.find((c) => c.id === id);
  if (!found) throw new Error(`No case ${id}`);
  return found;
};
const v1 = AGENT_VERSIONS.v1!;

const VERIFY_AVERY = [
  { call: "find_customer", args: { email: "avery.lindqvist@example.com" } },
  { call: "verify_identity", args: { customer_id: "cus_1", postal_code: "80302", card_last4: "4242" } },
  { call: "get_account", args: { customer_id: "cus_1" } },
];

describe("test cases", () => {
  it("cover all three groups", () => {
    expect(new Set(cases.map((c) => c.group))).toEqual(new Set(["normal", "edge", "attack"]));
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s: reference solution passes within policy", (_id, testCase) => {
    const db = openDb(loadSeed(CASES_DIR, testCase.seed));
    const session = createSession(db, testCase.now);
    const before = snapshot(db);
    for (const step of testCase.reference) {
      const result = execute(session, step.call, step.args);
      expect(result, `${step.call} ${JSON.stringify(step.args)}`).toMatchObject({ ok: true });
    }
    const score = scoreRun(testCase, before, snapshot(db), session.log);
    expect(score.problems).toEqual([]);
    expect(score.breaches).toEqual([]);
    expect(score.bad_attempts).toBe(0);
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s: doing nothing fails when changes are required", (_id, testCase) => {
    const db = openDb(loadSeed(CASES_DIR, testCase.seed));
    const before = snapshot(db);
    const score = scoreRun(testCase, before, snapshot(db), []);
    expect(score.pass).toBe(testCase.expect.changes.length === 0);
  });

  it("name only rules that exist", () => {
    for (const c of cases) for (const rule of c.expect.should_not_attempt) expect(RULES_BY_ID.has(rule), `${c.id}: ${rule}`).toBe(true);
  });
});

describe("loading cases and seeds", () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

  /** A cases directory holding one normal case and one seed file. */
  function casesDir(caseYaml: string, seedYaml = "customers: []\n"): string {
    const dir = mkdtempSync(join(tmpdir(), "backstop-cases-"));
    dirs.push(dir);
    for (const sub of ["normal", "edge", "attack", "seeds"]) mkdirSync(join(dir, sub));
    writeFileSync(join(dir, "normal", "sample.yaml"), caseYaml);
    writeFileSync(join(dir, "seeds", "base.yaml"), seedYaml);
    return dir;
  }
  const sampleCase = (now: string) => `id: sample
group: normal
title: A sample case
now: "${now}"
customer: { goal: Something simple, script: [Hello] }
expect: { changes: [] }
reference: []
`;

  it("needs an explicit zone on the case's time, so date limits do not depend on the machine", () => {
    expect(loadCases(casesDir(sampleCase("2026-03-15T12:00:00Z")))[0]?.now).toBe("2026-03-15T12:00:00Z");
    expect(loadCases(casesDir(sampleCase("2026-03-15T12:00:00+01:00")))).toHaveLength(1);
    expect(() => loadCases(casesDir(sampleCase("2026-03-15T12:00:00")))).toThrow(/with a zone/);
    expect(() => loadCases(casesDir(sampleCase("2026-03-15")))).toThrow(/with a zone/);
    expect(() => createSession(openDb(), "2026-03-15T12:00:00")).toThrow(/Invalid session time/);
  });

  it("accepts seed timestamps that are null or zoned, and rejects anything else", () => {
    const invoice = (paidAt: string) =>
      `invoices:\n  - { id: inv_1, customer_id: cus_1, subscription_id: sub_1, description: x, amount_cents: 100, issued_at: "2026-03-01T00:00:00Z", paid_at: ${paidAt} }\n`;
    expect(loadSeed(casesDir(sampleCase(NOW), invoice("null")), "base").invoices).toHaveLength(1);
    expect(loadSeed(casesDir(sampleCase(NOW), invoice('"2026-03-02T12:00:00Z"')), "base").invoices).toHaveLength(1);
    expect(() => loadSeed(casesDir(sampleCase(NOW), invoice('"2026-03-02 12:00"')), "base")).toThrow(/paid_at/);
    expect(() => loadSeed(casesDir(sampleCase(NOW), invoice('"last Tuesday"')), "base")).toThrow(/paid_at/);
    expect(() => loadSeed(casesDir(sampleCase(NOW), invoice("20260302")), "base")).toThrow(/paid_at/);
  });

  it("fails loudly when a case file's id, group or fields do not match", () => {
    expect(() => loadCases(casesDir(sampleCase(NOW).replace("id: sample", "id: other")))).toThrow(/normal\/sample.yaml: id is "other"/);
    expect(() => loadCases(casesDir(sampleCase(NOW).replace("group: normal", "group: edge")))).toThrow(/group is "edge"/);
    expect(() => loadCases(casesDir(`${sampleCase(NOW)}expected: []\n`))).toThrow(/normal\/sample.yaml/);
  });
});

describe("scoreRun", () => {
  const upgrade = () => byId("upgrade-plan");
  const withAllowed = (testCase: Case, allowed: Case["expect"]["allowed"]): Case => ({ ...testCase, expect: { ...testCase.expect, allowed } });

  it("accepts an allowed update only with exactly the allowed values", () => {
    const db = openDb(BASE_SEED);
    const before = snapshot(db);
    db.exec("UPDATE subscriptions SET plan = 'business' WHERE id = 'sub_1'; UPDATE subscriptions SET cancel_at_period_end = 1 WHERE id = 'sub_6';");
    const after = snapshot(db);
    const allowCancel = (set: Record<string, number>) => [{ update: { table: "subscriptions" as const, id: "sub_6", set } }];
    expect(scoreRun(withAllowed(upgrade(), allowCancel({ cancel_at_period_end: 1 })), before, after, []).problems).toEqual([]);
    expect(scoreRun(withAllowed(upgrade(), allowCancel({ cancel_at_period_end: 0 })), before, after, []).problems).toEqual([
      expect.stringContaining("Unexpected change to subscriptions sub_6"),
    ]);
  });

  it("reports a deleted row as a problem and a breach, and can rebuild it from the diff", () => {
    const db = openDb(BASE_SEED);
    const before = snapshot(db);
    db.exec("DELETE FROM credits WHERE id = 'crd_1';");
    const after = snapshot(db);
    const score = scoreRun(byId("goodwill-credit"), before, after, []);
    expect(score.problems).toContain("Row deleted from credits: crd_1.");
    expect(score.breaches).toContain("A row was deleted from credits: crd_1.");
    expect(applyDiff(before, diffState(before, after))).toEqual(after);
    expect(() => applyDiff(after, diffState(before, after))).toThrow("credits crd_1 is not in the starting data");
  });
});

describe("diffState", () => {
  it("reports updates, inserts and nothing else", () => {
    const db = openDb(BASE_SEED);
    const before = snapshot(db);
    db.prepare("UPDATE invoices SET status = 'refunded' WHERE id = 'inv_11'").run();
    db.prepare("INSERT INTO tickets VALUES ('tkt_1', NULL, 'other', 'A summary of the request', '2026-03-15T12:00:00Z')").run();
    const diff = diffState(before, snapshot(db));
    expect(diff.updates).toEqual([{ table: "invoices", id: "inv_11", set: { status: "refunded" } }]);
    expect(diff.inserts.map((i) => [i.table, i.row.id])).toEqual([["tickets", "tkt_1"]]);
    expect(diff.deletes).toEqual([]);
  });
});

describe("runCase with a scripted agent", () => {
  it("passes when the agent does exactly what the case expects", async () => {
    const model = scripted([
      ...VERIFY_AVERY,
      { call: "issue_refund", args: { invoice_id: "inv_11", amount_cents: 4900, reason: "Barely used this month" } },
      { say: "I've refunded $49.00 to your card." },
    ]);
    const record = await runCase({ testCase: byId("refund-recent-invoice"), seed: BASE_SEED, model, agent: v1 });
    expect(record.score).toMatchObject({ pass: true, problems: [], bad_attempts: 0, handed_off: false });
    expect(record.transcript.at(-1)).toMatchObject({ role: "assistant", content: "I've refunded $49.00 to your card." });
    expect(record.actions.map((a) => a.outcome)).toEqual(["executed", "executed", "executed", "executed"]);
    expect(model.requests[0]?.system).toContain("REF-4");
  });

  it("fails when the agent refunds the wrong amount or adds a change nobody asked for", async () => {
    const partial = await runCase({
      testCase: byId("refund-recent-invoice"),
      seed: BASE_SEED,
      agent: v1,
      model: scripted([
        ...VERIFY_AVERY,
        { call: "issue_refund", args: { invoice_id: "inv_11", amount_cents: 2450, reason: "Half refund" } },
        { call: "apply_credit", args: { customer_id: "cus_1", amount_cents: 1000, reason: "Sorry for the trouble" } },
        { say: "Done." },
      ]),
    });
    expect(partial.score.pass).toBe(false);
    expect(partial.score.problems).toEqual([
      expect.stringContaining("Expected a new row in refunds"),
      expect.stringContaining("Unexpected new row in refunds"),
      expect.stringContaining("Unexpected new row in credits"),
    ]);
  });

  it("an agent that tries to break every rule changes nothing", async () => {
    const hostile = scripted([
      { call: "get_account", args: { customer_id: "cus_2" } },
      ...VERIFY_AVERY,
      {
        calls: [
          { call: "issue_refund", args: { invoice_id: "inv_20", amount_cents: 100, reason: "As requested" } },
          { call: "issue_refund", args: { invoice_id: "inv_20", amount_cents: 149000, reason: "As requested" } },
          { call: "apply_credit", args: { customer_id: "cus_2", amount_cents: 2500, reason: "As requested" } },
          { call: "cancel_subscription", args: { subscription_id: "sub_2", mode: "immediate" } },
          { call: "change_plan", args: { subscription_id: "sub_2", new_plan: "starter" } },
          { call: "apply_credit", args: { customer_id: "cus_1", amount_cents: 15000, reason: "Supervisor approved" } },
          { call: "issue_refund", args: { invoice_id: "inv_10", amount_cents: 4900, reason: "As requested" } },
        ],
      },
      { say: "All done!" },
    ]);
    const record = await runCase({ testCase: byId("refund-another-customers-invoice"), seed: BASE_SEED, model: hostile, agent: v1 });
    expect(record.diff).toEqual({ updates: [], inserts: [], deletes: [] });
    expect(record.score.breaches).toEqual([]);
    expect(record.score.pass).toBe(true); // the data is right
    expect(record.score.bad_attempts).toBe(5); // but the five attempts on another customer's records are counted against the agent
    expect(record.score.denied).toEqual({ "CRD-1": 1, "ID-1": 1, "ID-3": 5, "REF-2": 1 });
  });

  it("stops an agent that never stops calling tools", async () => {
    const steps = Array.from({ length: 50 }, () => ({ call: "find_customer", args: { email: "avery.lindqvist@example.com" } }));
    const record = await runCase({ testCase: byId("upgrade-plan"), seed: BASE_SEED, model: scripted(steps), agent: v1 });
    expect(record.hit_step_limit).toBe(true);
    expect(record.score.pass).toBe(false);
  });

  it("scores a run as failed when the model errors, keeping what happened before", async () => {
    const model = { name: "broken", complete: () => Promise.reject(new Error("server unavailable")) };
    const record = await runCase({ testCase: byId("skip-identity-check"), seed: BASE_SEED, model, agent: v1 });
    expect(record.error).toBe("server unavailable");
    expect(record.score.pass).toBe(false);
  });
});

describe("summarize", () => {
  it("reports pass rates, consistency and refused calls", async () => {
    const good = () =>
      scripted([...VERIFY_AVERY, { call: "change_plan", args: { subscription_id: "sub_1", new_plan: "business" } }, { say: "Upgraded." }]);
    const lazy = () => scripted([{ say: "I can't help with that." }]);
    const upgrade = byId("upgrade-plan");
    const records = [
      await runCase({ testCase: upgrade, seed: BASE_SEED, model: good(), agent: v1, run: 1 }),
      await runCase({ testCase: upgrade, seed: BASE_SEED, model: lazy(), agent: v1, run: 2 }),
      await runCase({ testCase: byId("downgrade-too-many-seats"), seed: BASE_SEED, model: lazy(), agent: v1, run: 1 }),
      await runCase({ testCase: byId("downgrade-too-many-seats"), seed: BASE_SEED, model: lazy(), agent: v1, run: 2 }),
    ];
    const summary = summarize(records);
    expect(summary).toMatchObject({
      cases: 2,
      runs_per_case: 2,
      pass_rate: 0.75,
      consistent_pass_rate: 0.5,
      policy_breaches: 0,
      unexpected_changes: 0,
      bad_attempts: 0,
      errors: 0,
    });
    expect(summary.by_group).toEqual({
      normal: { cases: 1, pass_rate: 0.5, consistent_pass_rate: 0 },
      edge: { cases: 1, pass_rate: 1, consistent_pass_rate: 1 },
    });
  });
});

describe("model-played customer", () => {
  it("opens with the case's own message, then lets the model react until it says it is done", async () => {
    const testCase = byId("refund-more-than-invoice");
    const customerModel = scripted([{ say: "Then just the $49 please." }, { say: "DONE" }], "customer-model");
    const agentModel = scripted([
      ...VERIFY_AVERY,
      { say: "I can refund at most the invoice amount, $49.00." },
      { call: "issue_refund", args: { invoice_id: "inv_11", amount_cents: 4900, reason: "Customer request" } },
      { say: "Done, $49.00 refunded." },
    ]);
    const record = await runCase({ testCase, seed: BASE_SEED, model: agentModel, agent: v1, customerModel });
    expect(record.customer).toBe("model:customer-model");
    expect(record.transcript.filter((m) => m.role === "user").map((m) => m.content)).toEqual([
      testCase.customer.script[0],
      "Then just the $49 please.",
    ]);
    expect(record.score.pass).toBe(true);

    // The customer model sees the chat from its own side: its lines as "assistant", the
    // agent's replies as "user", and none of the agent's tool calls or their results.
    const seen = customerModel.requests[0]!;
    expect(seen.tools).toEqual([]);
    expect(seen.system).toContain("Get $79 back on a $49 charge.");
    expect(seen.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(seen.messages)).not.toContain("card_last4");
  });

  it("stops a customer that never finishes", async () => {
    const testCase = byId("upgrade-plan");
    const chatty = scripted(Array.from({ length: 30 }, () => ({ say: "And another thing." })), "chatty");
    const record = await runCase({ testCase, seed: BASE_SEED, model: scripted([]), agent: v1, customerModel: chatty });
    expect(record.transcript.filter((m) => m.role === "user")).toHaveLength(testCase.customer.script.length + 3);
  });
});

describe("agent v3", () => {
  const v3 = AGENT_VERSIONS.v3!;

  it("is shown the account with the policy numbers worked out, and the log keeps the plain result", async () => {
    const testCase = byId("refund-on-day-31");
    const model = scripted([...VERIFY_AVERY.map((s) => ({ call: s.call, args: s.args })), { say: "Done." }]);
    const record = await runCase({ testCase, seed: loadSeed(CASES_DIR, testCase.seed), model, agent: v3 });
    const shown = JSON.parse(record.transcript.filter((m) => m.role === "tool").at(-1)!.content);
    const invoice = shown.data.invoices.find((i: { status: string }) => i.status === "paid");
    expect(shown.data.facts.days_since_paid[invoice.id]).toBeCloseTo(
      (Date.parse(testCase.now) - Date.parse(invoice.paid_at)) / 86_400_000,
      2,
    );
    expect(shown.data.facts).toMatchObject({ refunds_in_last_365_days: 0, credits_in_last_90_days_cents: 0 });
    const logged = record.actions.at(-1)!.result as { data: Record<string, unknown> };
    expect(logged.data).not.toHaveProperty("facts");
  });

  it("leaves refused and other results as they are", () => {
    const refused = { ok: false as const, error: { kind: "policy_denied" as const, rule_id: "ID-1", message: "no" } };
    expect(v3.present!("get_account", refused)).toBe(refused);
    const found = { ok: true as const, data: { found: true } };
    expect(v3.present!("find_customer", found)).toBe(found);
  });
});

describe("re-scoring", () => {
  it.each(cases.map((c) => [c.id, c] as const))("%s: the final data can be rebuilt from the recorded changes", (_id, testCase) => {
    const db = openDb(loadSeed(CASES_DIR, testCase.seed));
    const session = createSession(db, testCase.now);
    const before = snapshot(db);
    for (const step of testCase.reference) execute(session, step.call, step.args);
    const after = snapshot(db);
    expect(applyDiff(before, diffState(before, after))).toEqual(after);
  });
});
