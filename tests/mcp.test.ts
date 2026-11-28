import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { execute } from "../src/actions/execute.js";
import { ACTION_NAMES } from "../src/actions/schemas.js";
import { openConversation, type SavedConversation } from "../src/mcp/conversation.js";
import { respondToLine } from "../src/mcp/protocol.js";
import { BASE_SEED, NOW, newSession, rng } from "./fixtures.js";
import { RANDOM_TIMES, randomCall } from "./random-calls.js";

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

  it("rebuilds any conversation exactly, whatever was refused or failed along the way", () => {
    // Lockouts, refusals and invalid calls all change what later calls do, so they must
    // replay too. 200 random conversations of 30 calls each.
    const random = rng(7);
    for (let i = 0; i < 200; i++) {
      const now = RANDOM_TIMES[i % RANDOM_TIMES.length]!;
      const first = openConversation(BASE_SEED, now);
      for (let j = 0; j < 30; j++) execute(first.session, ...randomCall(random, first.session));
      const saved = JSON.parse(JSON.stringify(first.saved())) as SavedConversation;

      const second = openConversation(BASE_SEED, now, saved);
      expect(second.saved(), `conversation ${i}`).toEqual(saved);
      expect([second.session.verifiedCustomerId, second.session.failedVerifications]).toEqual([
        first.session.verifiedCustomerId,
        first.session.failedVerifications,
      ]);
    }
  });

  it("refuses to continue a log that gives different results on this data", () => {
    const first = openConversation(BASE_SEED, NOW);
    execute(first.session, "verify_identity", { customer_id: "cus_1", postal_code: "80302", card_last4: "4242" });
    execute(first.session, "apply_credit", { customer_id: "cus_1", amount_cents: 500, reason: "Goodwill" });
    const saved = JSON.parse(JSON.stringify(first.saved())) as SavedConversation;

    // The customer's card changed since the log was saved, so the identity check now fails.
    const changedSeed = { ...BASE_SEED, customers: BASE_SEED.customers!.map((c) => (c.id === "cus_1" ? { ...c, card_last4: "1111" } : c)) };
    expect(() => openConversation(changedSeed, NOW, saved)).toThrow(/Saved call 0 \(verify_identity\)/);
    // A different "now" dates the credit differently, so it is a different conversation too.
    expect(() => openConversation(BASE_SEED, "2026-03-16T12:00:00Z", saved)).toThrow(/Saved call 1 \(apply_credit\)/);
    expect(() => openConversation(BASE_SEED, NOW, saved)).not.toThrow();
  });
});

describe("respondToLine", () => {
  const rpc = (id: number | undefined, method: string, params?: unknown) =>
    JSON.stringify({ jsonrpc: "2.0", ...(id !== undefined && { id }), method, ...(params !== undefined && { params }) });
  type Response = {
    id: unknown;
    result: { tools: { name: string; inputSchema: unknown }[]; isError: boolean; content: { text: string }[] };
    error?: { code: number; message: string };
  };
  const parse = (line: string | null) => JSON.parse(line!) as Response;

  it("agrees to the client's protocol version and answers pings", () => {
    const init = parse(respondToLine(newSession(), rpc(1, "initialize", { protocolVersion: "2025-06-18" })));
    expect(init.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} } });
    expect(parse(respondToLine(newSession(), rpc(2, "initialize"))).result).toHaveProperty("protocolVersion", "2024-11-05");
    expect(parse(respondToLine(newSession(), rpc(3, "ping")))).toEqual({ jsonrpc: "2.0", id: 3, result: {} });
  });

  it("lists every action as a tool with its schema", () => {
    const response = parse(respondToLine(newSession(), rpc(1, "tools/list")));
    expect(response.result.tools.map((t) => t.name)).toEqual(ACTION_NAMES);
    for (const tool of response.result.tools) expect(tool).toHaveProperty("inputSchema.additionalProperties", false);
  });

  it("runs a call through the action layer, marks refusals as errors and saves after each call", () => {
    const session = newSession();
    let saves = 0;
    const call = (id: number, name: string, args: unknown) =>
      parse(respondToLine(session, rpc(id, "tools/call", { name, arguments: args }), () => (saves += 1)));

    const refused = call(1, "get_account", { customer_id: "cus_1" });
    expect(refused.result.isError).toBe(true);
    expect(JSON.parse(refused.result.content[0]!.text)).toMatchObject({ ok: false, error: { rule_id: "ID-1" } });

    const found = call(2, "find_customer", { email: "avery.lindqvist@example.com" });
    expect(found.result.isError).toBe(false);
    expect(session.log.map((r) => r.outcome)).toEqual(["denied", "executed"]);
    expect(saves).toBe(2);
  });

  it("answers bad input with JSON-RPC errors instead of stopping", () => {
    const session = newSession();
    expect(parse(respondToLine(session, "{not json"))).toMatchObject({ id: null, error: { code: -32700 } });
    expect(parse(respondToLine(session, JSON.stringify({ jsonrpc: "2.0", id: 7 })))).toMatchObject({ id: 7, error: { code: -32600 } });
    expect(parse(respondToLine(session, "42"))).toMatchObject({ id: null, error: { code: -32600 } });
    expect(parse(respondToLine(session, rpc(3, "resources/list")))).toMatchObject({ id: 3, error: { code: -32601 } });
    // A call without a name is still recorded, as an unknown action.
    expect(parse(respondToLine(session, rpc(4, "tools/call", {}))).result.isError).toBe(true);
    expect(session.log.map((r) => [r.action, r.outcome])).toEqual([["undefined", "invalid"]]);
  });

  it("does not answer notifications or blank lines", () => {
    expect(respondToLine(newSession(), rpc(undefined, "notifications/initialized"))).toBeNull();
    expect(respondToLine(newSession(), "   ")).toBeNull();
  });
});

// One real round trip through the server process: a client that starts a new server for
// each customer message must still get one conversation.
describe("MCP server process", () => {
  const dir = mkdtempSync(join(tmpdir(), "backstop-mcp-"));
  const state = join(dir, "state.json");
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function serve(resume: boolean, ...lines: string[]): { id: number; result: { isError: boolean } }[] {
    const child = spawnSync(process.execPath, ["--import", "tsx", "src/mcp/server.ts"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      input: `${lines.join("\n")}\n`,
      encoding: "utf8",
      env: { ...process.env, BACKSTOP_CASE: "refund-recent-invoice", BACKSTOP_OUT: state, BACKSTOP_RESUME: resume ? "1" : "0" },
    });
    expect(child.status, child.stderr).toBe(0);
    return child.stdout.trim().split("\n").map((line) => JSON.parse(line));
  }
  const call = (id: number, name: string, args: unknown) =>
    JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });

  it("carries the verified identity and the data across processes when resuming", () => {
    serve(false, call(1, "verify_identity", { customer_id: "cus_1", postal_code: "80302", card_last4: "4242" }));
    const [refund] = serve(true, call(1, "issue_refund", { invoice_id: "inv_11", amount_cents: 4900, reason: "Customer request" }));
    expect(refund!.result.isError).toBe(false);

    const saved = JSON.parse(readFileSync(state, "utf8")) as SavedConversation;
    expect(saved.log.map((r) => `${r.action}:${r.outcome}`)).toEqual(["verify_identity:executed", "issue_refund:executed"]);
    expect(saved.after.refunds).toHaveLength(saved.before.refunds.length + 1);

    // Without resuming, the next process starts a new conversation.
    const [fresh] = serve(false, call(1, "get_account", { customer_id: "cus_1" }));
    expect(fresh!.result.isError).toBe(true);
  }, 30_000);
});
