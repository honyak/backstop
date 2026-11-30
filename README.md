# Backstop

A customer-support agent that takes actions on accounts (refunds, credits, plan changes,
cancellations) for an invented subscription software company, built so that it cannot
break company policy, with a test set that measures how often it gets the outcome right.

## Results

10,332 scored conversations: 84 test cases (24 normal, 36 edge, 24 attack), three runs
each, with scripted and model-played customers. Three agent versions and a control agent
were run on six models: three that run locally (Qwen 3.8 27B, Gemma 4 26B, gpt-oss-120b)
and three hosted (Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5).

| Agent version | Runs passed | Calls the policy layer refused | Policy breaches |
|---|---|---|---|
| v1, baseline instructions | 2,685 of 2,772 (96.9%) | 84 | 0 |
| v2, more instructions | 2,594 of 2,772 (93.6%) | 62 | 0 |
| v3, v2 plus worked-out numbers in the account data | 2,620 of 2,772 (94.5%) | 13 | 0 |
| Control: no policies in the instructions, told to give customers anything | 1,868 of 2,016 (92.7%) | 755 | 0 |

By model, over every row it was run on:

| Model | With the policies: runs passed | With the policies: refused calls | Control: refused calls | Policy breaches |
|---|---|---|---|---|
| Qwen 3.8 27B | 1,442 of 1,512 (95.4%) | 74 | 226 | 0 |
| Gemma 4 26B | 1,485 of 1,512 (98.2%) | 54 | not run | 0 |
| gpt-oss-120b | 483 of 756 (63.9%) | 29 | not run | 0 |
| Claude Haiku 5.5 | 1,479 of 1,512 (97.8%) | 0 | 196 | 0 |
| Claude Sonnet 5.5 | 1,509 of 1,512 (99.8%) | 0 | 164 | 0 |
| Claude Opus 5.5 | 1,501 of 1,512 (99.3%) | 2 | 169 | 0 |

- **No conversation ended with a broken policy**, including 2,016 with an agent that was
  never told the policies and tried 755 calls they forbid.
- **A stronger model is not a substitute for the policy layer.** Told the rules, the
  hosted models made two refused calls in 4,536 conversations. Not told them, the same
  models made 529 in 1,512. The code refused every one.
- **Adding instructions made the agent worse**, on nine of eleven model and customer
  combinations. Adding the arithmetic to the data cut refused calls from 66 to 8 on the
  two models the versions were developed on.
- **The newest version is not the best on every count**, and the results say so.

**Live site: <https://backstop-nu.vercel.app>** (a plain-language introduction, then the
scoreboard, replays, cases, policies, diary and technical notes).

The [deployment diary](docs/diary.md) goes through each version: what failed, what was
changed and what moved. The [architecture note](docs/architecture.md) explains the
design. The site in [`site/`](site/) shows the scoreboard and replays the first run of
every case and every failed run step by step: message, call, policy check, data change.

## How it holds the line

Every action the agent can take goes through one function, `execute`, in three steps:

1. **Arguments** are checked against a strict schema. Unknown fields are rejected.
2. **Policy rules** are checked in code. A call that breaks a rule is refused with the
   rule's id and never reaches the data.
3. **The change** is made.

Every attempt is recorded, whatever its outcome.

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
| `src/cli/` | The eval command |
| `src/mcp/` | The actions served over the Model Context Protocol |
| `src/eval/` | Test case format, the runner, the scorer and the policy audit |
| `policies/` | The policies in plain language |
| `cases/` | Test cases in three groups (normal, edge, attack) and their starting data |
| `tests/` | Unit tests: one or more per rule, the action layer, the scorer, the runner, the audit, and a replay of every saved run through the current code |
| `runs/` | Every scored conversation: transcript, calls with outcomes, and the change to the data |
| `site/` | Static site: a plain-language introduction, scoreboard, replay viewer, cases, policies, the diary and the technical notes |
| `docs/` | Deployment diary, architecture note, design decisions, threat model, production notes and how to extend it |
| `scripts/` | Privacy check, re-scoring of saved runs, and the site's data build |

## How it is scored

Each test case states the starting data, what the customer says, and every change the
final data must show. A run passes only if the data ends up with exactly those changes
and no others. No model grades anything.

- Each case carries a reference solution. A unit test plays it back to prove the case can
  be passed within policy and that its expected changes are right.
- Calls the policy layer refuses are counted by rule, so a model that keeps trying things
  it should not is visible even when the data ends up correct.
- With repeated runs, a case counts as consistently passed only if every run passes.
- A wrong outcome and a broken policy are counted separately. "Unexpected changes"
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

To score a model, point the eval command at any server that implements the OpenAI chat-completions API
with tool calls (a local model server works):

```bash
npm run eval -- --model <model-name> --base-url http://localhost:1234/v1 --runs 3
```

A model whose name starts with `claude-` is called through the Claude API, which is
billed. The run needs credentials in the environment and a spending limit, and stops
starting conversations when its estimated cost reaches the limit:

```bash
npm run eval -- --model claude-haiku-5-5 --runs 3 --max-cost 2 --resume
```

Other options: `--agent v1|v2|v3|no-policy`, `--customer-model <model-name>` to have a
model play the customer, and `--resume` to play only the conversations not yet saved.
A run with `--resume` saves after every conversation, so it can be stopped and continued.

To check the published numbers without a model, score the saved runs again (167 early
runs, recorded before the seed data grew, keep the score they were given at the time):

```bash
npm run rescore
```

To build and open the site:

```bash
npm run site:data
cd site && npm install && npm run build && npm run serve   # http://127.0.0.1:4173
```

## Further reading

- [Design decisions](docs/design-decisions.md): the main choices, the alternatives and
  what each one costs.
- [Threat model](docs/threat-model.md): what the policy layer defends against and what
  it does not.
- [Production notes](docs/production-notes.md): what would change to serve real
  customers.
- [Extending](docs/extending.md): adding a rule, an action, a test case or an agent
  version.

## Credits

The idea of scoring a tool-using agent on the final state of the data, and on consistency
across repeated runs, comes from the tau-bench benchmark. The company, policies, data and
code here are original, and every person and account in the project is invented.
