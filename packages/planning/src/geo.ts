export interface Pt {
  lat: number;
  lng: number;
}

const R = 6_371_000; // metres

/** Great-circle distance in metres (F2-01 / F2-11). */
export function haversine(a: Pt, b: Pt): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const la1 = toRad(a.lat);
  const la2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function distanceMatrix(pts: Pt[]): number[][] {
  const n = pts.length;
  const m: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = haversine(pts[i]!, pts[j]!);
      m[i]![j] = d;
      m[j]![i] = d;
    }
  }
  return m;
}

export function centroid(pts: Pt[]): Pt {
  if (!pts.length) return { lat: 0, lng: 0 };
  const s = pts.reduce(
    (acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }),
    { lat: 0, lng: 0 },
  );
  return { lat: s.lat / pts.length, lng: s.lng / pts.length };
}

function toRad(d: number): number {
  return (d * Math.PI) / 180;
}
