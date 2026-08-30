/** F8-06: all date/time/distance/currency formatting via Intl, never string concat. */

export function fmtDate(iso: string | null, locale: string): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", weekday: "short" }).format(
    new Date(iso),
  );
}

export function fmtDuration(sec: number, locale: string): string {
  const min = Math.round(sec / 60);
  if (min < 60) return new Intl.NumberFormat(locale).format(min) + (locale.startsWith("zh") ? " 分" : " min");
  const h = Math.floor(min / 60);
  const m = min % 60;
  return locale.startsWith("zh") ? `${h} 小時 ${m} 分` : `${h} h ${m} min`;
}

export function fmtDistance(m: number, locale: string): string {
  return m >= 1000
    ? new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(m / 1000) + " km"
    : new Intl.NumberFormat(locale).format(Math.round(m)) + " m";
}

export function fmtFare(
  fare: { currency: string; amount: number } | null,
  locale: string,
): string | null {
  if (!fare) return null;
  return new Intl.NumberFormat(locale, { style: "currency", currency: fare.currency }).format(
    fare.amount,
  );
}
