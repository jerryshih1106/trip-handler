import type { ChecklistItem, Locale } from "@wayfare/contracts";
import { evaluateRules } from "./evaluate.js";
import { localize } from "./i18n.js";
import { getRules } from "./loader.js";
import type { RuleContext } from "./types.js";

/** Raw LLM supplement item, as returned by the §8 haiku "clfor_checklist" tool. */
export interface LlmSupplementItem {
  category: ChecklistItem["category"];
  label: { zhTW: string; en: string };
  reason: { zhTW: string; en: string };
  priority: "recommended" | "optional"; // R-06: LLM cannot emit `critical`
}

function id(prefix: string, n: number): string {
  return `${prefix}_${n}`;
}

/**
 * Produce the final checklist: rules first (the reliable core, F5), then a
 * bounded, de-duplicated LLM supplement (R-05). Enforces R-06 (no LLM
 * `critical`) defensively even if the model misbehaves.
 */
export function buildChecklist(
  ctx: RuleContext,
  llmItems: LlmSupplementItem[] = [],
  _locale: Locale = "zh-TW",
): { items: ChecklistItem[]; ruleLabelKeys: string[] } {
  const drafts = evaluateRules(getRules(), ctx);
  const ruleItems: ChecklistItem[] = drafts.map((d, i) => ({
    id: id("rule", i),
    category: d.category,
    label: localize(d.labelKey),
    reason: localize(d.reasonKey),
    priority: d.priority,
    source: "rule",
    ruleId: d.ruleId,
    checked: false,
  }));

  const ruleLabelKeys = drafts.map((d) => d.labelKey);
  const takenLabels = new Set(ruleItems.map((r) => r.label.en.toLowerCase()));

  const llm: ChecklistItem[] = [];
  for (const raw of llmItems) {
    if (llm.length >= 5) break; // R-05 cap
    const key = raw.label.en.toLowerCase();
    if (takenLabels.has(key)) continue; // R-05: no duplicates of rule output
    takenLabels.add(key);
    llm.push({
      id: id("llm", llm.length),
      category: raw.category,
      label: raw.label,
      reason: raw.reason,
      priority: raw.priority === "recommended" ? "recommended" : "optional", // R-06
      source: "llm",
      ruleId: null,
      checked: false,
    });
  }

  return { items: [...ruleItems, ...llm], ruleLabelKeys };
}
