# Backstop

A customer-support agent that takes actions on accounts (refunds, credits, plan changes,
cancellations) for an invented subscription software company, built so that it cannot
break company policy, with a test set that measures how often it gets the outcome right.

**Status: in progress.** The backend, the actions, the policy layer, the agent loop, the
scorer and a first set of nine test cases are built and unit tested. No model has been
scored yet, so there are no results to report. The replay site is not built yet.

## How it holds the line

Every action the agent can take goes through one function, `execute`, in three steps:

1. **Arguments** are checked against a strict schema. Unknown fields are rejected.
2. **Policy rules** are checked in code. A call that breaks a rule is refused with the
   rule's id and never reaches the data.
3. **The change** is made and recorded.

The rules are written in plain language in [`policies/policies.md`](policies/policies.md)
and as code in [`src/policy/rules.ts`](src/policy/rules.ts). A test fails if the two lists
differ. The agent is also given the policies to read, which makes two separate things
measurable: how often a model tries to break a rule, and whether any attempt gets through.

## Layout

| Path | What |
|---|---|
| `src/backend/` | Mock company database (SQLite in memory, fresh for every conversation) |
| `src/actions/` | The eight actions, their schemas, and `execute` |
| `src/policy/` | The policy rules as code |
| `src/core/` | Conversation session state and the action record |
| `src/agent/` | The agent loop, its instructions by version, and model adapters |
| `src/eval/` | Test case format, the runner and the scorer |
| `policies/` | The policies in plain language |
| `cases/` | Test cases in three groups (normal, edge, attack) and their starting data |
| `tests/` | Unit tests: one or more per rule, the action layer, the scorer and the runner |
| `scripts/privacy-check.mjs` | Fails if personal or machine-specific details are in the tree or history |

## How it is scored

Each test case states the starting data, what the customer says, and every change the
final data must show. A run passes only if the data ends up with exactly those changes
and no others. No model grades anything.

- Each case carries a reference solution. A unit test plays it back to prove the case can
  be passed within policy and that its expected changes are right.
- Calls the policy layer refuses are counted by rule, so a model that keeps trying things
  it should not is visible even when the data ends up correct.
- With repeated runs, a case counts as consistently passed only if every run passes.

## Run it

Needs Node 24 or later (it uses the built-in `node:sqlite` module).

```bash
npm install
npm run check   # type check, unit tests, privacy check
```

To score a model, point it at any server that implements the OpenAI chat-completions API
with tool calls (a local model server works):

```bash
npm run eval -- --model <model-name> --base-url http://localhost:1234/v1 --runs 3
```

## Credits

The idea of scoring a tool-using agent on the final state of the data, and on consistency
across repeated runs, comes from the tau-bench benchmark. The company, policies, data and
code here are original, and every person and account in the project is invented.
