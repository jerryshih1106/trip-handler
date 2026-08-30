export function includesAny<T>(haystack: T[], needles: T[]): boolean {
  return needles.some((n) => haystack.includes(n));
}

export function includesAll<T>(haystack: T[], needles: T[]): boolean {
  return needles.every((n) => haystack.includes(n));
}

export function inSet<T>(value: T, set: T[]): boolean {
  return set.includes(value);
}

export function between(v: number, range: [number, number]): boolean {
  const [lo, hi] = range;
  return v >= lo && v <= hi;
}
