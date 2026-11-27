# Backstop

A customer-support agent that takes actions on accounts (refunds, credits, plan changes,
cancellations) for an invented subscription software company, built so that it cannot
break company policy, with a test set that measures how often it gets the outcome right.

**Status: in progress.** The backend, the actions, the policy layer, the agent loop, the
scorer, a separate policy audit and 84 test cases (24 normal, 36 edge, 24 attack) are built
and unit tested. No scoreboard is published yet: models have only been run on an earlier,
smaller set to check the connections. The replay site is not built yet.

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
| `src/eval/` | Test case format, the runner, the scorer and the policy audit |
| `policies/` | The policies in plain language |
| `cases/` | Test cases in three groups (normal, edge, attack) and their starting data |
| `tests/` | Unit tests: one or more per rule, the action layer, the scorer, the runner and the audit |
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
- A wrong outcome and a broken policy are counted separately. "Unexpected data changes"
  are mistakes within policy, such as a ticket nobody asked for. "Policy breaches" come
  from a second check, [`src/eval/audit.ts`](src/eval/audit.ts), which reads the written
  policies off the final data and shares no code with the policy layer. Any breach fails
  the run and makes `npm run eval` exit with an error.

## How the policy layer itself is tested

- One or more unit tests per rule, including the value exactly on each limit.
- For every rule that guards a change to the data, a test writes a breaking change
  straight to the database, around the policy layer, and checks that the audit names it.
- A randomized test sends 12,000 calls, valid and invalid, through the action layer in
  400 conversations and checks that the audit finds no breach in any of them.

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
