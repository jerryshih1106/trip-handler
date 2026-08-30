import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv, { type ValidateFunction } from "ajv";
import { ruleFileSchema } from "./schema.js";
import type { Rule } from "./types.js";

const ajv = new Ajv({ allErrors: true, strict: false });
let validator: ValidateFunction | null = null;

function getValidator(): ValidateFunction {
  validator ??= ajv.compile(ruleFileSchema);
  return validator;
}

export interface LoadResult {
  rules: Rule[];
  errors: Array<{ file: string; message: string }>;
}

const RULES_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "rules",
);

/**
 * Load + validate every rule file. Duplicate rule ids across files are an
 * error (R-03 spirit: CI must fail). Pure w.r.t. the filesystem contents.
 */
export function loadRules(dir: string = RULES_DIR): LoadResult {
  const validate = getValidator();
  const errors: LoadResult["errors"] = [];
  const rules: Rule[] = [];
  const seen = new Set<string>();

  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(dir, file), "utf8"));
    } catch (e) {
      errors.push({ file, message: `invalid JSON: ${(e as Error).message}` });
      continue;
    }
    if (!validate(parsed)) {
      for (const err of validate.errors ?? []) {
        errors.push({ file, message: `${err.instancePath} ${err.message}` });
      }
      continue;
    }
    for (const rule of parsed as Rule[]) {
      if (seen.has(rule.id)) {
        errors.push({ file, message: `duplicate rule id "${rule.id}"` });
        continue;
      }
      seen.add(rule.id);
      rules.push(rule);
    }
  }
  return { rules, errors };
}

let cache: Rule[] | null = null;
/** Memoised valid rule set for runtime use. Throws if any file is invalid. */
export function getRules(): Rule[] {
  if (cache) return cache;
  const { rules, errors } = loadRules();
  if (errors.length) {
    throw new Error(
      `rule files invalid:\n${errors.map((e) => ` - ${e.file}: ${e.message}`).join("\n")}`,
    );
  }
  cache = rules;
  return rules;
}
