"use client";

import { ACTIVITY_TAGS, COMPANIONS, createTripRequest } from "@wayfare/contracts";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "@/i18n/routing";
import { ApiClientError, createTrip } from "@/lib/api";

type DateMode = "days" | "dates";

export function TripForm({ locale }: { locale: string }) {
  const t = useTranslations("form");
  const router = useRouter();

  const [countryCode, setCountryCode] = useState("JP");
  const [cities, setCities] = useState([{ placeId: "tokyo", nights: 4 }]);
  const [dateMode, setDateMode] = useState<DateMode>("dates");
  const [days, setDays] = useState(4);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [pace, setPace] = useState<"relaxed" | "standard" | "packed">("standard");
  const [tags, setTags] = useState<string[]>([]);
  const [companions, setCompanions] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = (arr: string[], v: string, set: (x: string[]) => void) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = createTripRequest.safeParse({
      countryCode,
      cities,
      dateMode,
      days: dateMode === "days" ? days : undefined,
      startDate: dateMode === "dates" ? startDate : undefined,
      endDate: dateMode === "dates" ? endDate : undefined,
      pace,
      activityTags: tags,
      companions,
      extraRequests: extra,
      locale,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "invalid");
      return;
    }
    setBusy(true);
    try {
      const { tripId } = await createTrip(parsed.data);
      router.push(`/trips/${tripId}`);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? (err.problem.detail ?? err.problem.title ?? "error")
          : "network error",
      );
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit} style={{ marginTop: 16 }}>
      <label>{t("country")}</label>
      <input value={countryCode} onChange={(e) => setCountryCode(e.target.value.toUpperCase())} maxLength={2} />

      <label>{t("cities")}</label>
      {cities.map((c, i) => (
        <div className="row" key={i} style={{ marginBottom: 6 }}>
          <input
            style={{ flex: 2 }}
            value={c.placeId}
            onChange={(e) =>
              setCities(cities.map((x, j) => (j === i ? { ...x, placeId: e.target.value } : x)))
            }
          />
          <input
            style={{ flex: 1 }}
            type="number"
            min={1}
            value={c.nights}
            aria-label={t("nights")}
            onChange={(e) =>
              setCities(cities.map((x, j) => (j === i ? { ...x, nights: Number(e.target.value) } : x)))
            }
          />
        </div>
      ))}
      {cities.length < 4 && (
        <button type="button" className="secondary" onClick={() => setCities([...cities, { placeId: "", nights: 1 }])}>
          + {t("addCity")}
        </button>
      )}

      <label>{t("dateMode")}</label>
      <select value={dateMode} onChange={(e) => setDateMode(e.target.value as DateMode)}>
        <option value="dates">{t("dates")}</option>
        <option value="days">{t("days")}</option>
      </select>
      {dateMode === "days" ? (
        <input type="number" min={1} max={14} value={days} onChange={(e) => setDays(Number(e.target.value))} />
      ) : (
        <div className="row">
          <input type="date" aria-label={t("startDate")} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <input type="date" aria-label={t("endDate")} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
      )}

      <label>{t("pace")}</label>
      <select value={pace} onChange={(e) => setPace(e.target.value as typeof pace)}>
        <option value="relaxed">{t("paceRelaxed")}</option>
        <option value="standard">{t("paceStandard")}</option>
        <option value="packed">{t("packedPacked")}</option>
      </select>

      <label>{t("activityTags")}</label>
      <div>
        {ACTIVITY_TAGS.map((tag) => (
          <span
            key={tag}
            className={`tag ${tags.includes(tag) ? "on" : ""}`}
            onClick={() => toggle(tags, tag, setTags)}
            role="checkbox"
            aria-checked={tags.includes(tag)}
            tabIndex={0}
          >
            {tag}
          </span>
        ))}
      </div>

      <label>{t("companions")}</label>
      <div>
        {COMPANIONS.map((c) => (
          <span
            key={c}
            className={`tag ${companions.includes(c) ? "on" : ""}`}
            onClick={() => toggle(companions, c, setCompanions)}
            role="checkbox"
            aria-checked={companions.includes(c)}
            tabIndex={0}
          >
            {c}
          </span>
        ))}
      </div>

      <label>{t("extraRequests")}</label>
      <textarea rows={3} maxLength={300} value={extra} onChange={(e) => setExtra(e.target.value)} />

      {error && <p className="pill crit" style={{ marginTop: 12 }}>{error}</p>}
      <div style={{ marginTop: 16 }}>
        <button disabled={busy}>{t("submit")}</button>
      </div>
    </form>
  );
}
