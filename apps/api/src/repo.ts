import type { ChecklistItem, Trip, TripDay, TripNotice } from "@wayfare/contracts";

export interface StoredTrip {
  trip: Trip;
  guestOrUser: { type: "guest" | "user"; id: string };
}

/**
 * Persistence boundary. The production implementation is Drizzle-backed
 * (`@wayfare/db`); this in-memory one keeps the API runnable in `mock` mode and
 * in tests. Swap via `createServer({ repo })`.
 */
export interface TripRepo {
  create(t: StoredTrip): Promise<void>;
  get(id: string): Promise<StoredTrip | null>;
  getBySlug(slug: string): Promise<StoredTrip | null>;
  list(owner: { type: "guest" | "user"; id: string }, limit: number): Promise<Trip[]>;
  patch(id: string, mut: (t: Trip) => void): Promise<StoredTrip | null>;
  setDays(id: string, days: TripDay[]): Promise<void>;
  setChecklist(id: string, items: ChecklistItem[], notices: TripNotice[]): Promise<void>;
  mergeGuest(guestId: string, userId: string): Promise<number>;
}

export class MemoryTripRepo implements TripRepo {
  private byId = new Map<string, StoredTrip>();

  async create(t: StoredTrip) {
    this.byId.set(t.trip.id, t);
  }
  async get(id: string) {
    return this.byId.get(id) ?? null;
  }
  async getBySlug(slug: string) {
    for (const t of this.byId.values()) if (t.trip.shareSlug === slug) return t;
    return null;
  }
  async list(owner: { type: "guest" | "user"; id: string }, limit: number) {
    return [...this.byId.values()]
      .filter((t) => t.guestOrUser.type === owner.type && t.guestOrUser.id === owner.id)
      .slice(0, limit)
      .map((t) => t.trip);
  }
  async patch(id: string, mut: (t: Trip) => void) {
    const t = this.byId.get(id);
    if (!t) return null;
    mut(t.trip);
    return t;
  }
  async setDays(id: string, days: TripDay[]) {
    const t = this.byId.get(id);
    if (t) t.trip.days = days;
  }
  async setChecklist(id: string, items: ChecklistItem[], notices: TripNotice[]) {
    const t = this.byId.get(id);
    if (t) {
      t.trip.checklist = items;
      t.trip.notices = notices;
    }
  }
  async mergeGuest(guestId: string, userId: string) {
    let n = 0;
    for (const t of this.byId.values()) {
      if (t.guestOrUser.type === "guest" && t.guestOrUser.id === guestId) {
        t.guestOrUser = { type: "user", id: userId };
        t.trip.ownerType = "user";
        t.trip.expiresAt = null; // F7-04 / AC-06
        n++;
      }
    }
    return n;
  }
}
