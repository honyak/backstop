import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { toolDefinitions } from "../src/actions/execute.js";
import { AGENT_VERSIONS } from "../src/agent/prompt.js";
import { loadCases } from "../src/eval/case.js";
import { customerInstructions } from "../src/eval/customer.js";
import { CASES_DIR, NOW } from "./fixtures.js";

// The saved runs were recorded with these exact texts. Changing any of them, even a
// word, means the published conversations no longer show what the current code would
// show a model, so the change belongs in a new agent version, not an edit to an old one.
// The instructions include policies/policies.md, so an edit there shows up here too.
// saved-runs.test.ts covers the other half: rule messages, action results, the facts block.

const fingerprint = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

describe("what the models were shown", () => {
  it.each([
    ["v1", "2903496fe5a125ac"],
    ["v2", "b192213205658c27"],
    ["v3", "c630db9574301eaf"],
    ["no-policy", "82d3a6feb6385f93"],
  ])("agent %s's instructions are unchanged", (version, expected) => {
    expect(fingerprint(AGENT_VERSIONS[version]!.system(NOW))).toBe(expected);
  });

  it("covers every agent version", () => {
    expect(Object.keys(AGENT_VERSIONS)).toEqual(["v1", "v2", "v3", "no-policy"]);
  });

  it("the tool names, descriptions and argument schemas are unchanged", () => {
    expect(fingerprint(JSON.stringify(toolDefinitions()))).toBe("59e22785f9852a6f");
  });

  it("the instructions for model-played customers are unchanged", () => {
    const all = loadCases(CASES_DIR).map(customerInstructions).join("\n---\n");
    expect(fingerprint(all)).toBe("05c8d330149b759a");
  });
});
