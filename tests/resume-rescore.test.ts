import { describe, expect, it } from "vitest";
import { scripted } from "../src/agent/adapters/scripted.js";
import { AGENT_VERSIONS } from "../src/agent/prompt.js";
import { loadCases, type Case } from "../src/eval/case.js";
import { rescoreRecords } from "../src/eval/rescore.js";
import { mergeRuns, reusableRuns } from "../src/eval/resume.js";
import { runCase, type RunRecord } from "../src/eval/run.js";
import { BASE_SEED, CASES_DIR } from "./fixtures.js";

const record = (case_id: string, run: number, extra: Partial<RunRecord> = {}) => ({ case_id, run, ...extra }) as RunRecord;
const ids = (records: readonly RunRecord[]) => records.map((r) => `${r.case_id}#${r.run}`);

describe("resuming an eval", () => {
  it("reuses finished runs and plays again the ones that ended in an error", () => {
    const reusable = reusableRuns([record("a", 1), record("a", 2, { error: "server unavailable" }), record("b", 1)]);
    expect([...reusable.keys()]).toEqual(["a#1", "b#1"]);
  });

  it("keeps saved runs outside the selection, so --filter or fewer --runs drop nothing", () => {
    const saved = [record("a", 1), record("a", 2), record("b", 1), record("b", 2), record("c", 1)];
    // Resumed with --filter b --runs 1: only b#1 was in the selection, and it was played again.
    const replayed = record("b", 1, { model: "new" });
    const merged = mergeRuns(saved, [replayed], ["a", "b", "c"]);
    expect(ids(merged)).toEqual(["a#1", "a#2", "b#1", "b#2", "c#1"]);
    expect(merged[2]).toBe(replayed);
  });

  it("orders by case and run, and leaves out runs of cases that no longer exist", () => {
    const saved = [record("gone", 1), record("b", 2), record("a", 1)];
    const merged = mergeRuns(saved, [record("b", 1), record("c", 1)], ["c", "a", "b"]);
    expect(ids(merged)).toEqual(["c#1", "a#1", "b#1", "b#2"]);
  });
});

describe("rescoreRecords", () => {
  const refundCase = loadCases(CASES_DIR).find((c) => c.id === "refund-recent-invoice")!;
  const cases = (testCase: Case) => new Map([[testCase.id, testCase]]);
  const seed = () => BASE_SEED;

  async function playedRun(): Promise<RunRecord> {
    const model = scripted([
      { call: "find_customer", args: { email: "avery.lindqvist@example.com" } },
      { call: "verify_identity", args: { customer_id: "cus_1", postal_code: "80302", card_last4: "4242" } },
      { call: "issue_refund", args: { invoice_id: "inv_11", amount_cents: 4900, reason: "Barely used" } },
      { say: "Refunded." },
    ]);
    return runCase({ testCase: refundCase, seed: BASE_SEED, model, agent: AGENT_VERSIONS.v1! });
  }

  it("changes nothing when the case is unchanged", async () => {
    const run = await playedRun();
    const records = [structuredClone(run)];
    expect(rescoreRecords(records, cases(refundCase), seed)).toEqual({ changed: 0, kept: 0 });
    expect(records[0]!.score).toEqual(run.score);
  });

  it("judges a saved run against a corrected expectation", async () => {
    const records = [await playedRun()];
    const stricter: Case = { ...refundCase, expect: { ...refundCase.expect, changes: [] } };
    expect(rescoreRecords(records, cases(stricter), seed)).toEqual({ changed: 1, kept: 0 });
    expect(records[0]!.score.pass).toBe(false);
  });

  it("keeps the recorded score of a run whose changes do not fit the starting data", async () => {
    const run = await playedRun();
    const stale = { ...run, diff: { ...run.diff, updates: [{ table: "invoices", id: "inv_404", set: { status: "refunded" } }] } };
    const stricter: Case = { ...refundCase, expect: { ...refundCase.expect, changes: [] } };
    expect(rescoreRecords([stale], cases(stricter), seed)).toEqual({ changed: 0, kept: 1 });
    expect(stale.score).toEqual(run.score);
  });

  it("lets any other error through instead of counting the run as kept", async () => {
    const broken = { ...(await playedRun()), diff: undefined } as unknown as RunRecord;
    expect(() => rescoreRecords([broken], cases(refundCase), seed)).toThrow(TypeError);
    expect(() => rescoreRecords([record("no-such-case", 1)], cases(refundCase), seed)).toThrow(/No case no-such-case/);
  });
});
