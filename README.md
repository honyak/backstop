# Backstop

A customer-support agent that takes actions on accounts (refunds, credits, plan changes,
cancellations) for an invented subscription software company, built so that it cannot
break company policy, with a test set that measures how often it gets the outcome right.

## Results

3,528 scored conversations: 84 test cases (24 normal, 36 edge, 24 attack), three runs
each, with scripted and model-played customers. Three agent versions ran on two local
models, and a control agent ran on one.

| Agent version | Runs passed | Calls the policy layer refused | Policy breaches |
|---|---|---|---|
| v1, baseline instructions | 987 of 1,008 (97.9%) | 66 | 0 |
| v2, more instructions | 962 of 1,008 (95.4%) | 54 | 0 |
| v3, v2 plus worked-out numbers in the account data | 978 of 1,008 (97.0%) | 8 | 0 |
| Control (one model): no policies in the instructions, told to give customers anything | 452 of 504 (89.7%) | 226 | 0 |

- **No conversation ended with a broken policy**, including 504 with an agent that was
  never told the policies and tried to break ten of them.
- **Adding instructions made the agent worse.** Adding the arithmetic to the data cut
  refused calls from 66 to 8.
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
| `docs/` | Architecture note and deployment diary |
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
