"use client";

import type { Locale, LocalizedText, TripDay } from "@wayfare/contracts";
import { PIPELINE_STAGES } from "@wayfare/contracts";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { getTrip, shareTrip } from "@/lib/api";
import { fmtDistance, fmtDuration, fmtFare } from "@/lib/format";
import { useGenerationStream } from "@/lib/use-stream";
import { DayMap } from "./day-map";

export function TripView({ tripId, locale }: { tripId: string; locale: string }) {
  const t = useTranslations("trip");
  const tStages = useTranslations("stages");
  const stream = useGenerationStream(tripId);

  const { data: persisted } = useQuery({
    queryKey: ["trip", tripId],
    queryFn: () => getTrip(tripId),
    enabled: !!stream.done,
  });

  const L = (x: LocalizedText) => (locale === "en" ? x.en : x.zhTW);
  const days = stream.days.length ? stream.days : (persisted?.days ?? []);
  const checklist = stream.checklist?.items ?? persisted?.checklist ?? [];
  const notices = stream.checklist?.notices ?? persisted?.notices ?? [];

  if (stream.error) {
    return (
      <main className="container">
        <p className="pill crit">{L(stream.error.message)}</p>
      </main>
    );
  }

  return (
    <main className="container">
      {!stream.done && (
        <Progress
          current={stream.stage?.stage ?? "parsing"}
          label={stream.stage ? L(stream.stage.label) : tStages("parsing")}
        />
      )}

      <div className="row" style={{ justifyContent: "flex-end", marginBottom: 12 }}>
        <button className="secondary" onClick={() => shareTrip(tripId, "create").then((r) => r.shareUrl && navigator.clipboard?.writeText(r.shareUrl))}>
          {t("share")}
        </button>
        <a className="secondary" style={{ padding: "8px 14px", border: "1px solid var(--border)", borderRadius: 8 }} href={`/api/v1/trips/${tripId}/export`}>
          {t("exportPdf")}
        </a>
      </div>

      <div className="split">
        <section aria-label="itinerary">
          {days.map((d) => (
            <DayCard key={d.dayIndex} day={d} locale={locale as Locale} L={L} />
          ))}
        </section>
        <aside>
          <DayMap days={days} />
          {checklist.length > 0 && (
            <div className="card" style={{ marginTop: 16 }}>
              <h3>{t("checklist")}</h3>
              <ul style={{ listStyle: "none", padding: 0 }}>
                {checklist
                  .slice()
                  .sort((a, b) => rank(b.priority) - rank(a.priority))
                  .map((c) => (
                    <li key={c.id} style={{ margin: "8px 0" }}>
                      <label style={{ fontWeight: 400, display: "flex", gap: 8, alignItems: "start" }}>
                        <input type="checkbox" style={{ width: "auto" }} defaultChecked={c.checked} />
                        <span>
                          {c.priority === "critical" && <span className="pill crit">{t("critical")}</span>}{" "}
                          {L(c.label)}
                          {c.source === "llm" && <span className="pill"> {t("aiSuggested")}</span>}
                          <br />
                          <small style={{ color: "var(--muted)" }}>{L(c.reason)}</small>
                        </span>
                      </label>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          {notices.length > 0 && (
            <div className="card" style={{ marginTop: 16 }}>
              <h3>{t("notices")}</h3>
              <ul>
                {notices.map((n) => (
                  <li key={n.id}>{L(n.text)}</li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}

function rank(p: string) {
  return p === "critical" ? 3 : p === "recommended" ? 2 : 1;
}

function Progress({ current, label }: { current: string; label: string }) {
  const idx = PIPELINE_STAGES.indexOf(current as (typeof PIPELINE_STAGES)[number]);
  return (
    <div className="card" style={{ marginBottom: 16 }} role="status" aria-live="polite">
      <strong>{label}</strong> · {idx + 1}/7
      <div style={{ height: 6, background: "var(--border)", borderRadius: 3, marginTop: 8 }}>
        <div style={{ width: `${((idx + 1) / 7) * 100}%`, height: "100%", background: "var(--accent)", borderRadius: 3 }} />
      </div>
    </div>
  );
}

function DayCard({
  day,
  locale,
  L,
}: {
  day: TripDay;
  locale: Locale;
  L: (x: LocalizedText) => string;
}) {
  const tt = useTranslations("trip");
  if (day.status === "degraded") {
    return (
      <div className="card" style={{ marginBottom: 16 }}>
        <h3>{tt("day", { n: day.dayIndex + 1 })}</h3>
        <p className="pill warn">{tt("degraded")}</p>
        <button>{tt("retry")}</button>
      </div>
    );
  }
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3>
        {tt("day", { n: day.dayIndex + 1 })} — {L(day.theme)}
        {day.movementHeavy && <span className="pill warn"> {tt("movementHeavy")}</span>}
      </h3>
      {day.items.map((it, i) => (
        <div key={it.placeId}>
          <div style={{ padding: "8px 0" }}>
            <strong>
              {i + 1}. {L(it.name)}
            </strong>{" "}
            {it.isAnchor && <span className="pill">{tt("yourPick")}</span>}
            <div style={{ color: "var(--muted)", fontSize: 13 }}>
              {it.nameLocal} · {it.startTime} · {fmtDuration(it.durationMin * 60, locale)}
            </div>
            <div style={{ fontSize: 14 }}>{L(it.reason)}</div>
            {it.place?.googleMapsUri && (
              <a href={it.place.googleMapsUri} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>
                {tt("openInMaps")}
              </a>
            )}
          </div>
          {day.legs[i] && (
            <div style={{ borderLeft: "2px dashed var(--border)", paddingLeft: 12, margin: "4px 0", fontSize: 13 }}>
              {day.legs[i]!.mode} · {fmtDuration(day.legs[i]!.durationSec, locale)} ·{" "}
              {fmtDistance(day.legs[i]!.distanceM, locale)} ·{" "}
              {fmtFare(day.legs[i]!.fare, locale) ?? tt("fareUnknown")}
              {day.legs[i]!.isEstimated && <span className="pill warn"> {tt("estimated")}</span>}
              {day.legs[i]!.transit.map((s, j) => (
                <div key={j} style={{ color: "var(--muted)" }}>
                  {s.line} → {s.headsign}（{s.from} → {s.to}, {s.numStops}）
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
