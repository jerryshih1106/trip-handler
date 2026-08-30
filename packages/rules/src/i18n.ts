import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locale, LocalizedText } from "@wayfare/contracts";

const I18N_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "i18n");
const cache = new Map<Locale, Record<string, string>>();

function dict(locale: Locale): Record<string, string> {
  let d = cache.get(locale);
  if (!d) {
    d = JSON.parse(readFileSync(join(I18N_DIR, `${locale}.json`), "utf8"));
    cache.set(locale, d!);
  }
  return d!;
}

/**
 * F8-07: resolve a `item.*` / `reason.*` key to bilingual text. Missing keys
 * surface visibly (`⟨key⟩`) rather than silently — caught in tests.
 */
export function localize(key: string): LocalizedText {
  const zh = dict("zh-TW")[key];
  const en = dict("en")[key];
  return {
    zhTW: zh ?? `⟨${key}⟩`,
    en: en ?? `⟨${key}⟩`,
  };
}

/** Keys that exist in neither locale file — used by the rules CI check. */
export function missingKeys(keys: string[]): string[] {
  const zh = dict("zh-TW");
  const en = dict("en");
  return keys.filter((k) => !(k in zh) || !(k in en));
}
