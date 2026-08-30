import type { LocalizedText } from "@wayfare/contracts";

export interface FitItemInput {
  placeId: string;
  durationMin: number;
  /** opening windows for the day's weekday; null → unknown, treat as open. */
  windows: Array<{ open: string; close: string }> | null;
}

export interface FitLegInput {
  durationSec: number;
}

export interface FittedItem {
  placeId: string;
  startTime: string;
  durationMin: number;
  openingWarning: LocalizedText | null;
  demoted: boolean; // F2.1 step 6: "當日備選"
}

export interface ScheduleFit {
  items: FittedItem[];
  /** ids that could not be fitted and were demoted to standby. */
  standby: string[];
}

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h! * 60 + m!;
};
const toClock = (min: number) => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/**
 * F2.1 step 6: walk the day from `startTime`, adding stay + transit. If an item
 * would be visited outside its opening window, try nudging start within the same
 * day; if impossible, mark a warning and demote it to standby.
 */
export function fitSchedule(
  items: FitItemInput[],
  legs: FitLegInput[],
  startTime: string,
  activeHoursMax: number,
): ScheduleFit {
  const dayEnd = toMin(startTime) + activeHoursMax * 60;
  let cursor = toMin(startTime);
  const out: FittedItem[] = [];
  const standby: string[] = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    let arrive = cursor;
    let warning: LocalizedText | null = null;
    let demoted = false;

    if (it.windows && it.windows.length) {
      const opensOk = it.windows.some(
        (w) => arrive >= toMin(w.open) - 1 && arrive + it.durationMin <= toMin(w.close) + 1,
      );
      if (!opensOk) {
        // try to arrive exactly at the earliest window opening that still fits
        const candidate = it.windows
          .map((w) => toMin(w.open))
          .filter((o) => o >= arrive && o + it.durationMin <= dayEnd)
          .sort((a, b) => a - b)[0];
        if (candidate != null) {
          arrive = candidate;
        } else {
          demoted = true;
          warning = {
            zhTW: "此景點營業時間與當日動線衝突，已移為當日備選",
            en: "Opening hours clash with the day's route — moved to standby",
          };
        }
      }
    }

    if (!demoted && arrive + it.durationMin > dayEnd) {
      demoted = true;
      warning = {
        zhTW: "當日時間不足，已移為當日備選",
        en: "Not enough time left in the day — moved to standby",
      };
    }

    if (demoted) {
      standby.push(it.placeId);
      out.push({
        placeId: it.placeId,
        startTime: toClock(arrive),
        durationMin: it.durationMin,
        openingWarning: warning,
        demoted: true,
      });
      continue;
    }

    out.push({
      placeId: it.placeId,
      startTime: toClock(arrive),
      durationMin: it.durationMin,
      openingWarning: warning,
      demoted: false,
    });
    cursor = arrive + it.durationMin + Math.round((legs[i]?.durationSec ?? 0) / 60);
  }

  return { items: out, standby };
}
