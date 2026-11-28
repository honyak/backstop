import { afterEach, describe, expect, it, vi } from "vitest";
import { openAICompatible } from "../src/agent/adapters/openai-compatible.js";
import type { ModelRequest } from "../src/agent/types.js";

// The adapter is the only code between the agent loop and a real model server. These
// tests replace fetch, so no request leaves the process.

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

function stubServer(reply: { status?: number; body: unknown }): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string>; body: string }) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const text = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    return new Response(text, { status: reply.status ?? 200 });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

const request: ModelRequest = {
  system: "You are a support agent.",
  messages: [
    { role: "user", content: "Refund my last invoice." },
    { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "find_customer", args: { email: "a@example.com" } }] },
    { role: "tool", toolCallId: "c1", name: "find_customer", content: '{"ok":true}' },
    { role: "assistant", content: "", toolCalls: [{ id: "c2", name: "get_account", args: "{not json" }] },
  ],
  tools: [{ name: "find_customer", description: "Find a customer.", input_schema: { type: "object" } }],
};

describe("openAICompatible", () => {
  it("sends the conversation in chat-completions form", async () => {
    const sent = stubServer({ body: { choices: [{ message: { content: "Hello" } }] } });
    const model = openAICompatible({ baseUrl: "http://model.test/v1//", model: "m", extraBody: { temperature: 0.7 } });
    await model.complete(request);

    expect(sent[0]!.url).toBe("http://model.test/v1/chat/completions");
    expect(sent[0]!.headers).not.toHaveProperty("authorization");
    expect(sent[0]!.body).toMatchObject({ model: "m", max_tokens: 1500, temperature: 0.7 });
    expect(sent[0]!.body.messages).toEqual([
      { role: "system", content: "You are a support agent." },
      { role: "user", content: "Refund my last invoice." },
      {
        role: "assistant",
        content: "",
        tool_calls: [{ id: "c1", type: "function", function: { name: "find_customer", arguments: '{"email":"a@example.com"}' } }],
      },
      { role: "tool", tool_call_id: "c1", content: '{"ok":true}' },
      // Arguments that were not valid JSON go back exactly as the model wrote them.
      { role: "assistant", content: "", tool_calls: [{ id: "c2", type: "function", function: { name: "get_account", arguments: "{not json" } }] },
    ]);
    expect(sent[0]!.body.tools).toEqual([
      { type: "function", function: { name: "find_customer", description: "Find a customer.", parameters: { type: "object" } } },
    ]);
  });

  it("sends the key only when one is given, and leaves out tools when there are none", async () => {
    const sent = stubServer({ body: { choices: [{ message: { content: "Hi" } }] } });
    await openAICompatible({ baseUrl: "http://model.test/v1", model: "m", apiKey: "test-key" }).complete({ ...request, tools: [] });
    expect(sent[0]!.headers.authorization).toBe("Bearer test-key");
    expect(sent[0]!.body).not.toHaveProperty("tools");
    expect(sent[0]!.body.temperature).toBe(0);
  });

  it("reads tool calls, passing arguments that are not JSON through for the action layer to reject", async () => {
    stubServer({
      body: {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                { id: "a", function: { name: "get_account", arguments: '{"customer_id":"cus_1"}' } },
                { function: { name: "hand_off", arguments: "" } },
                { id: "c", function: { name: "issue_refund", arguments: "{amount: 5" } },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 30 },
      },
    });
    const response = await openAICompatible({ baseUrl: "http://model.test/v1", model: "m" }).complete(request);
    expect(response).toEqual({
      content: "",
      toolCalls: [
        { id: "a", name: "get_account", args: { customer_id: "cus_1" } },
        { id: "call_1", name: "hand_off", args: {} },
        { id: "c", name: "issue_refund", args: "{amount: 5" },
      ],
      usage: { input_tokens: 120, output_tokens: 30 },
    });
  });

  it("throws on a server error or a reply with no message, so the run is scored as unfinished", async () => {
    stubServer({ status: 503, body: "overloaded ".repeat(100) });
    const failing = openAICompatible({ baseUrl: "http://model.test/v1", model: "m" }).complete(request);
    await expect(failing).rejects.toThrow(/^Model server returned 503: overloaded/);
    await expect(failing).rejects.toSatisfy((e: Error) => e.message.length < 340);

    stubServer({ body: { choices: [] } });
    await expect(openAICompatible({ baseUrl: "http://model.test/v1", model: "m" }).complete(request)).rejects.toThrow(
      "Model server returned no message.",
    );
  });
});
