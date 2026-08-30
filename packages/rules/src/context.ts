import type {
  ActivityTag,
  Companion,
  Place,
  PlaceFlag,
  TripBrief,
} from "@wayfare/contracts";
import type { RuleContext } from "./types.js";

export interface ClimateSample {
  avgTempC: number | null;
  precipitationMm: number | null;
}

/** Very small plug-type table; destination vs. the user's locale region. */
const PLUG_BY_COUNTRY: Record<string, string[]> = {
  JP: ["A", "B"],
  US: ["A", "B"],
  TW: ["A", "B"],
  KR: ["C", "F"],
  TH: ["A", "B", "C"],
  GB: ["G"],
  DE: ["C", "F"],
  FR: ["C", "E"],
};
const PLUG_BY_LOCALE: Record<string, string[]> = {
  "zh-TW": ["A", "B"],
  en: ["A", "B"],
};

/** §8.3 R-02: assemble the pure RuleContext from resolved trip data. */
export function buildRuleContext(
  brief: TripBrief,
  places: Place[],
  climate: ClimateSample,
): RuleContext {
  const activityTags = unique(places.flatMap((p) => p.activityTags)) as ActivityTag[];
  const placeFlags = unique(places.flatMap((p) => p.placeFlags)) as PlaceFlag[];

  const destPlugs = PLUG_BY_COUNTRY[brief.countryCode] ?? [];
  const homePlugs = PLUG_BY_LOCALE[brief.locale] ?? [];
  const plugMismatch =
    destPlugs.length > 0 &&
    homePlugs.length > 0 &&
    !destPlugs.some((p) => homePlugs.includes(p));

  return {
    activityTags,
    placeFlags,
    countryCode: brief.countryCode,
    month: brief.month,
    avgTempC: climate.avgTempC,
    precipitationMm: climate.precipitationMm,
    tripDays: brief.totalDays,
    companions: brief.companions as Companion[],
    plugMismatch,
  };
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}
