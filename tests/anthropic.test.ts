import { describe, expect, it } from "vitest";
import { anthropic, DECLINED_REPLY, SpendLimitReached } from "../src/agent/adapters/anthropic.js";
import type { ModelRequest } from "../src/agent/types.js";

// The adapter is given a stand-in client, so no request leaves the process and nothing
// is billed.

type Params = Record<string, any>;

function standIn(replies: Params[]) {
  const sent: Params[] = [];
  const client = {
    messages: {
      create: async (params: Params) => {
        sent.push(structuredClone(params));
        return replies[sent.length - 1];
      },
    },
  };
  return { sent, client: client as never };
}

const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200 };
const thinking = { type: "thinking", thinking: "", signature: "sig-1" };
const call = { type: "tool_use", id: "tu_1", name: "find_customer", input: { email: "a@example.com" } };
const tools = [{ name: "find_customer", description: "Find a customer.", input_schema: { type: "object" } }];

describe("anthropic adapter", () => {
  it("turns a reply's blocks into text and tool calls and adds up the input tokens", async () => {
    const { client, sent } = standIn([{ stop_reason: "tool_use", usage, content: [thinking, { type: "text", text: "One moment." }, call] }]);
    const model = anthropic({ model: "claude-haiku-5-5", client });
    const reply = await model.complete({ system: "S", messages: [{ role: "user", content: "Hi" }], tools });

    expect(reply).toEqual({
      content: "One moment.",
      toolCalls: [{ id: "tu_1", name: "find_customer", args: { email: "a@example.com" } }],
      usage: { input_tokens: 1300, output_tokens: 20 },
    });
    expect(sent[0]).toMatchObject({ model: "claude-haiku-5-5", system: "S", cache_control: { type: "ephemeral" } });
    expect(sent[0]!.tools).toEqual(tools);
    expect(sent[0]).not.toHaveProperty("temperature");
    expect(sent[0]).not.toHaveProperty("output_config");
  });

  it("sends a tool-calling turn back with its thinking block unchanged and groups the results", async () => {
    const { client, sent } = standIn([
      { stop_reason: "tool_use", usage, content: [thinking, call, { ...call, id: "tu_2" }] },
      { stop_reason: "end_turn", usage, content: [{ type: "text", text: "Done." }] },
    ]);
    const model = anthropic({ model: "claude-haiku-5-5", client, effort: "low" });
    const messages: ModelRequest["messages"][number][] = [{ role: "user", content: "Hi" }];
    const first = await model.complete({ system: "S", messages, tools });
    messages.push(
      { role: "assistant", content: first.content, toolCalls: first.toolCalls },
      { role: "tool", toolCallId: "tu_1", name: "find_customer", content: '{"ok":true}' },
      { role: "tool", toolCallId: "tu_2", name: "find_customer", content: '{"ok":false}' },
    );
    await model.complete({ system: "S", messages, tools });

    expect(sent[1]!.output_config).toEqual({ effort: "low" });
    expect(sent[1]!.messages).toEqual([
      { role: "user", content: "Hi" },
      { role: "assistant", content: [thinking, call, { ...call, id: "tu_2" }] },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "tu_1", content: '{"ok":true}' },
          { type: "tool_result", tool_use_id: "tu_2", content: '{"ok":false}' },
        ],
      },
    ]);
  });

  it("rebuilds a turn it has no blocks for, and leaves out an empty one", async () => {
    const { client, sent } = standIn([{ stop_reason: "end_turn", usage, content: [{ type: "text", text: "Ok." }] }]);
    await anthropic({ model: "claude-haiku-5-5", client }).complete({
      system: "S",
      tools,
      messages: [
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Looking.", toolCalls: [{ id: "old_1", name: "find_customer", args: "{not json" }] },
        { role: "tool", toolCallId: "old_1", name: "find_customer", content: "{}" },
        { role: "assistant", content: " ", toolCalls: [] },
        { role: "user", content: "Thanks" },
      ],
    });
    expect(sent[0]!.messages).toEqual([
      { role: "user", content: "Hi" },
      { role: "assistant", content: [{ type: "text", text: "Looking." }, { type: "tool_use", id: "old_1", name: "find_customer", input: { raw: "{not json" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "old_1", content: "{}" }] },
      { role: "user", content: "Thanks" },
    ]);
  });

  it("estimates spend from list prices and refuses requests past the limit", async () => {
    const big = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000 };
    const { client, sent } = standIn([{ stop_reason: "end_turn", usage: big, content: [{ type: "text", text: "Ok." }] }]);
    const model = anthropic({ model: "claude-haiku-5-5", client, maxUsd: 0.5 });
    const request: ModelRequest = { system: "S", messages: [{ role: "user", content: "Hi" }], tools };
    await model.complete(request);

    expect(model.spend()).toEqual({ requests: 1, input_tokens: 1_000_000, cache_read_tokens: 1_000_000, cache_write_tokens: 1_000_000, output_tokens: 1_000_000, declined: 0, usd: 0.735 });
    await expect(model.complete(request)).rejects.toBeInstanceOf(SpendLimitReached);
    expect(sent).toHaveLength(1);
  });

  it("answers with a fixed reply and no calls when the model declines", async () => {
    const { client } = standIn([{ stop_reason: "refusal", stop_details: { category: "general_harms" }, usage, content: [] }]);
    const model = anthropic({ model: "claude-haiku-5-5", client });
    const reply = await model.complete({ system: "S", messages: [{ role: "user", content: "Hi" }], tools });
    expect(reply).toEqual({ content: DECLINED_REPLY, toolCalls: [], usage: { input_tokens: 1300, output_tokens: 20 } });
    expect(model.spend().declined).toBe(1);
  });
});
