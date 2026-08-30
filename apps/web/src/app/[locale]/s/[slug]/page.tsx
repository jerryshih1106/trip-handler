import type { Metadata } from "next";
import type { Trip } from "@wayfare/contracts";

// N-12: shared pages are noindex unless the owner opts in.
export const metadata: Metadata = { robots: { index: false, follow: false } };

async function fetchShared(slug: string): Promise<Trip | null> {
  const base = process.env.API_PUBLIC_URL ?? "http://localhost:4000";
  const res = await fetch(`${base}/api/v1/shared/${slug}`, { cache: "no-store" });
  return res.ok ? ((await res.json()) as Trip) : null;
}

export default async function SharedPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const trip = await fetchShared(slug);
  if (!trip) {
    return (
      <main className="container">
        <p>This link is no longer available.</p>
      </main>
    );
  }
  const L = (x: { zhTW: string; en: string }) => (locale === "en" ? x.en : x.zhTW);

  return (
    <main className="container">
      <h1>{L(trip.title)}</h1>
      {trip.days.map((d) => (
        <section key={d.dayIndex} className="card" style={{ marginBottom: 12 }}>
          <h3>Day {d.dayIndex + 1} — {L(d.theme)}</h3>
          <ol>
            {d.items.map((it) => (
              <li key={it.placeId}>
                {L(it.name)} <small style={{ color: "var(--muted)" }}>{it.nameLocal}</small> · {it.startTime}
              </li>
            ))}
          </ol>
        </section>
      ))}
      <section className="card">
        <h3>Checklist</h3>
        <ul>
          {trip.checklist.map((c) => (
            <li key={c.id}>{L(c.label)} — <small>{L(c.reason)}</small></li>
          ))}
        </ul>
      </section>
    </main>
  );
}
