"use client";

import type { TripDay } from "@wayfare/contracts";
import { APIProvider, Map, AdvancedMarker } from "@vis.gl/react-google-maps";
import { useState } from "react";

const DAY_COLORS = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777"];

/**
 * F3: interactive map is loaded ONCE here, only on the trip detail page. List
 * pages / share previews use Static Maps (see spec cost note). Falls back to a
 * text list when no browser key is configured (F3-10).
 */
export function DayMap({ days }: { days: TripDay[] }) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;
  const [selected, setSelected] = useState(0);
  const day = days[selected];
  const points =
    day?.items.flatMap((it) => (it.place ? [{ ...it.place.location, seq: it.seq }] : [])) ?? [];
  const center = points[0] ?? { lat: 35.68, lng: 139.76 };

  if (!key) {
    return (
      <div className="card">
        <p style={{ color: "var(--muted)" }}>
          Map disabled (no NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY). Itinerary is fully readable without it.
        </p>
      </div>
    );
  }

  return (
    <div className="card" style={{ padding: 0, overflow: "hidden" }}>
      <div className="row" style={{ padding: 8 }}>
        {days.map((d, i) => (
          <button
            key={d.dayIndex}
            className={i === selected ? "" : "secondary"}
            style={{ borderColor: DAY_COLORS[i % 7] }}
            onClick={() => setSelected(i)}
          >
            {d.dayIndex + 1}
          </button>
        ))}
      </div>
      <div style={{ height: "40vh", minHeight: 320 }}>
        <APIProvider apiKey={key}>
          <Map
            defaultCenter={center}
            defaultZoom={12}
            mapId={process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID_LIGHT}
            gestureHandling="greedy"
            disableDefaultUI
          >
            {points.map((p) => (
              <AdvancedMarker key={p.seq} position={{ lat: p.lat, lng: p.lng }}>
                <span
                  style={{
                    background: DAY_COLORS[selected % 7],
                    color: "#fff",
                    borderRadius: "50%",
                    width: 24,
                    height: 24,
                    display: "grid",
                    placeItems: "center",
                    fontSize: 12,
                  }}
                  aria-label={`stop ${p.seq + 1}`}
                >
                  {p.seq + 1}
                </span>
              </AdvancedMarker>
            ))}
          </Map>
        </APIProvider>
      </div>
    </div>
  );
}
