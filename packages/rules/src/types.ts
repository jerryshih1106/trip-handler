import type {
  ActivityTag,
  ChecklistCategory,
  ChecklistPriority,
  Companion,
  PlaceFlag,
} from "@wayfare/contracts";

/**
 * §8.3 R-02: the evaluator is a pure function of this context. Everything here
 * is serialisable so rule evaluation can be snapshot-tested.
 */
export interface RuleContext {
  /** Union of activityTags across every place in the itinerary (§8.2). */
  activityTags: ActivityTag[];
  /** Union of place_flags across every place (§8.2). */
  placeFlags: PlaceFlag[];
  countryCode: string;
  /** Departure month 1..12, or null in pure-days mode (§8.2: month rules skip). */
  month: number | null;
  /** Open-Meteo climatological average for destination + month. */
  avgTempC: number | null;
  precipitationMm: number | null;
  tripDays: number;
  companions: Companion[];
  /** §8.2 plugMismatch: destination plug types ≠ user's locale-region plugs. */
  plugMismatch: boolean;
}

export type Comparable = number;

export interface Condition {
  activityTags?: { includesAny?: string[]; includesAll?: string[] };
  placeFlags?: { includesAny?: string[]; includesAll?: string[] };
  companions?: { includesAny?: string[]; includesAll?: string[] };
  countryCode?: { in?: string[]; notIn?: string[] };
  month?: { in?: number[] };
  avgTempC?: { lt?: number; gt?: number; between?: [number, number] };
  precipitationMm?: { gt?: number; lt?: number };
  tripDays?: { lt?: number; gt?: number };
  plugMismatch?: { isTrue?: boolean };
}

export interface WhenClause {
  all?: Array<Condition | WhenClause>;
  any?: Array<Condition | WhenClause>;
  not?: Condition | WhenClause;
}

export interface RuleItem {
  labelKey: string;
  reasonKey: string;
  /** Optional per-item override of the rule-level priority. */
  priority?: ChecklistPriority;
  category?: ChecklistCategory;
}

/** §8.1 rule file entry — pure data, no code. */
export interface Rule {
  id: string;
  priority: ChecklistPriority;
  category: ChecklistCategory;
  when: WhenClause;
  items: RuleItem[];
}

/** Output of one matched rule item, before i18n resolution. */
export interface DraftItem {
  ruleId: string;
  labelKey: string;
  reasonKey: string;
  category: ChecklistCategory;
  priority: ChecklistPriority;
  source: "rule";
}
