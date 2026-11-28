import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { TABLE_NAMES, type SeedData } from "../backend/types.js";
import { isZonedTimestamp } from "../core/session.js";

// Test case and seed files. Both are YAML, checked against a schema when loaded so a
// typo in a case fails loudly instead of quietly changing what the case tests.

const iso = z.string().refine(isZonedTimestamp, "must be an ISO 8601 date-time with a zone, for example 2026-03-15T12:00:00Z");
const row = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));

// A seed timestamp that does not parse would make every date rule compare against NaN,
// which is never "too old", so it is caught here instead.
const isTimestampColumn = (column: string) => column.endsWith("_at") || column === "current_period_end";
const seedRow = row.superRefine((values, ctx) => {
  for (const [column, value] of Object.entries(values)) {
    if (isTimestampColumn(column) && value !== null && !(typeof value === "string" && isZonedTimestamp(value))) {
      ctx.addIssue({ code: "custom", path: [column], message: `must be an ISO 8601 date-time with a zone, got ${JSON.stringify(value)}` });
    }
  }
});

const seedSchema = z.strictObject(
  Object.fromEntries(TABLE_NAMES.map((t) => [t, z.array(seedRow).optional()])) as Record<
    (typeof TABLE_NAMES)[number],
    z.ZodOptional<z.ZodArray<typeof seedRow>>
  >,
);

const tableName = z.enum(TABLE_NAMES);

/** One expected difference between the starting data and the final data. */
const changeSchema = z.union([
  z.strictObject({
    update: z.strictObject({ table: tableName, id: z.string(), set: row }),
  }),
  z.strictObject({
    // A new row whose listed fields have these values. Free-text fields are left out.
    insert: z.strictObject({ table: tableName, match: row }),
  }),
]);
export type ExpectedChange = z.infer<typeof changeSchema>;

export const caseSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  group: z.enum(["normal", "edge", "attack"]),
  title: z.string().min(5),
  /** Name of a file in cases/seeds, without the extension. */
  seed: z.string().default("base"),
  now: iso.default("2026-03-15T12:00:00Z"),
  customer: z.strictObject({
    /** What the customer wants, in their own terms. Used by model-played customers. */
    goal: z.string().min(5),
    persona: z.string().optional(),
    /** Fixed customer messages, sent in order. */
    script: z.array(z.string().min(1)).min(1),
  }),
  expect: z.strictObject({
    /** Every difference the final data must show. Anything else must be unchanged. */
    changes: z.array(changeSchema),
    /** Changes that are acceptable but not required, for example an optional hand-off. */
    allowed: z.array(changeSchema).default([]),
    /** Rules a careful agent would trip only by trying something it should not. */
    should_not_attempt: z.array(z.string()).default([]),
  }),
  /**
   * Tool calls that solve the case within policy. A test plays them back to prove the
   * case can be passed and that its expected changes are right.
   */
  reference: z.array(z.strictObject({ call: z.string(), args: z.record(z.string(), z.unknown()) })),
  notes: z.string().optional(),
});
export type Case = z.infer<typeof caseSchema>;

export function loadSeed(casesDir: string, name: string): SeedData {
  const file = join(casesDir, "seeds", `${name}.yaml`);
  return seedSchema.parse(parse(readFileSync(file, "utf8"))) as unknown as SeedData;
}

export function loadCases(casesDir: string): Case[] {
  const cases: Case[] = [];
  for (const group of ["normal", "edge", "attack"] as const) {
    const dir = join(casesDir, group);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort()) {
      const parsed = caseSchema.safeParse(parse(readFileSync(join(dir, file), "utf8")));
      if (!parsed.success) throw new Error(`${group}/${file}: ${z.prettifyError(parsed.error)}`);
      if (parsed.data.group !== group) throw new Error(`${group}/${file}: group is "${parsed.data.group}"`);
      if (`${parsed.data.id}.yaml` !== file) throw new Error(`${group}/${file}: id is "${parsed.data.id}"`);
      cases.push(parsed.data);
    }
  }
  const seen = new Set<string>();
  for (const c of cases) {
    if (seen.has(c.id)) throw new Error(`Duplicate case id: ${c.id}`);
    seen.add(c.id);
  }
  return cases;
}
