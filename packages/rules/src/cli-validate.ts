/* R-03: run in CI — `pnpm --filter @wayfare/rules validate`. Exits non-zero on
 * any schema violation, duplicate id, or missing i18n key. */
import { loadRules } from "./loader.js";
import { missingKeys } from "./i18n.js";

const { rules, errors } = loadRules();

for (const e of errors) console.error(`✖ ${e.file}: ${e.message}`);

const keys = rules.flatMap((r) => r.items.flatMap((i) => [i.labelKey, i.reasonKey]));
const missing = missingKeys([...new Set(keys)]);
for (const k of missing) console.error(`✖ i18n: missing key "${k}" in one or both locales`);

if (errors.length || missing.length) {
  console.error(`\n${errors.length + missing.length} problem(s) — rule set invalid.`);
  process.exit(1);
}
console.log(`✓ ${rules.length} rules valid, ${keys.length} i18n keys resolved.`);
