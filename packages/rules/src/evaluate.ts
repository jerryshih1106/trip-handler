import type { ChecklistPriority } from "@wayfare/contracts";
import { between, includesAll, includesAny } from "./operators.js";
import type {
  Condition,
  DraftItem,
  Rule,
  RuleContext,
  WhenClause,
} from "./types.js";

const PRIORITY_RANK: Record<ChecklistPriority, number> = {
  critical: 3,
  recommended: 2,
  optional: 1,
};

function isWhenClause(x: Condition | WhenClause): x is WhenClause {
  return "all" in x || "any" in x || "not" in x;
}

function evalCondition(c: Condition, ctx: RuleContext): boolean {
  if (c.activityTags) {
    if (c.activityTags.includesAny && !includesAny(ctx.activityTags, c.activityTags.includesAny)) return false;
    if (c.activityTags.includesAll && !includesAll(ctx.activityTags, c.activityTags.includesAll)) return false;
  }
  if (c.placeFlags) {
    if (c.placeFlags.includesAny && !includesAny(ctx.placeFlags, c.placeFlags.includesAny)) return false;
    if (c.placeFlags.includesAll && !includesAll(ctx.placeFlags, c.placeFlags.includesAll)) return false;
  }
  if (c.companions) {
    if (c.companions.includesAny && !includesAny(ctx.companions, c.companions.includesAny)) return false;
    if (c.companions.includesAll && !includesAll(ctx.companions, c.companions.includesAll)) return false;
  }
  if (c.countryCode) {
    if (c.countryCode.in && !c.countryCode.in.includes(ctx.countryCode)) return false;
    if (c.countryCode.notIn && c.countryCode.notIn.includes(ctx.countryCode)) return false;
  }
  if (c.month) {
    // §8.2: month rules simply do not trigger in pure-days mode.
    if (ctx.month == null) return false;
    if (c.month.in && !c.month.in.includes(ctx.month)) return false;
  }
  if (c.avgTempC) {
    if (ctx.avgTempC == null) return false;
    if (c.avgTempC.lt != null && !(ctx.avgTempC < c.avgTempC.lt)) return false;
    if (c.avgTempC.gt != null && !(ctx.avgTempC > c.avgTempC.gt)) return false;
    if (c.avgTempC.between && !between(ctx.avgTempC, c.avgTempC.between)) return false;
  }
  if (c.precipitationMm) {
    if (ctx.precipitationMm == null) return false;
    if (c.precipitationMm.gt != null && !(ctx.precipitationMm > c.precipitationMm.gt)) return false;
    if (c.precipitationMm.lt != null && !(ctx.precipitationMm < c.precipitationMm.lt)) return false;
  }
  if (c.tripDays) {
    if (c.tripDays.lt != null && !(ctx.tripDays < c.tripDays.lt)) return false;
    if (c.tripDays.gt != null && !(ctx.tripDays > c.tripDays.gt)) return false;
  }
  if (c.plugMismatch?.isTrue != null) {
    if (ctx.plugMismatch !== c.plugMismatch.isTrue) return false;
  }
  return true;
}

function evalWhen(w: Condition | WhenClause, ctx: RuleContext): boolean {
  if (!isWhenClause(w)) return evalCondition(w, ctx);
  if (w.all && !w.all.every((n) => evalWhen(n, ctx))) return false;
  if (w.any && !w.any.some((n) => evalWhen(n, ctx))) return false;
  if (w.not && evalWhen(w.not, ctx)) return false;
  return true;
}

/** Test a single rule against a context (exposed for per-rule unit tests, R-04). */
export function ruleMatches(rule: Rule, ctx: RuleContext): boolean {
  return evalWhen(rule.when, ctx);
}

/**
 * §8.3 R-01: evaluate every rule against one context, collect matched items,
 * dedupe by labelKey keeping the highest priority. Pure, no I/O (R-02).
 */
export function evaluateRules(rules: Rule[], ctx: RuleContext): DraftItem[] {
  const byLabel = new Map<string, DraftItem>();
  for (const rule of rules) {
    if (!ruleMatches(rule, ctx)) continue;
    for (const item of rule.items) {
      const draft: DraftItem = {
        ruleId: rule.id,
        labelKey: item.labelKey,
        reasonKey: item.reasonKey,
        category: item.category ?? rule.category,
        priority: item.priority ?? rule.priority,
        source: "rule",
      };
      const existing = byLabel.get(item.labelKey);
      if (!existing || PRIORITY_RANK[draft.priority] > PRIORITY_RANK[existing.priority]) {
        byLabel.set(item.labelKey, draft);
      }
    }
  }
  return [...byLabel.values()].sort(
    (a, b) =>
      PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
      a.category.localeCompare(b.category) ||
      a.labelKey.localeCompare(b.labelKey),
  );
}
