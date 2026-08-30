/**
 * §5 資料模型. PostGIS `geography(Point)` columns use Drizzle's custom-type
 * escape hatch (§4.2). Bilingual jsonb columns all conform to
 * contracts' `localizedText` (DM-04).
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const geographyPoint = customType<{ data: { lat: number; lng: number }; driverData: string }>({
  dataType() {
    return "geography(Point, 4326)";
  },
  toDriver(v) {
    return `SRID=4326;POINT(${v.lng} ${v.lat})`;
  },
});

export const users = pgTable("users", {
  id: text("id").primaryKey(), // uuidv7
  email: text("email").notNull().unique(),
  locale: text("locale").notNull().default("zh-TW"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const guests = pgTable("guests", {
  id: text("id").primaryKey(), // uuidv7 (F7-01)
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  upgradedUserId: text("upgraded_user_id").references(() => users.id),
});

export const cities = pgTable(
  "cities",
  {
    id: text("id").primaryKey(),
    countryCode: text("country_code").notNull(),
    nameLocal: text("name_local").notNull(),
    nameZhTw: text("name_zh_tw").notNull(),
    nameEn: text("name_en").notNull(),
    center: geographyPoint("center").notNull(),
    timezone: text("timezone").notNull(),
    supported: boolean("supported").notNull().default(false), // RK-02 / Q-01
  },
  (t) => ({ byCountry: index("cities_country_idx").on(t.countryCode) }),
);

export const places = pgTable(
  "places",
  {
    id: text("id").primaryKey(),
    googlePlaceId: text("google_place_id").notNull(),
    nameLocal: text("name_local").notNull(),
    nameZhTw: text("name_zh_tw").notNull(),
    nameEn: text("name_en").notNull(),
    geom: geographyPoint("geom").notNull(),
    cityId: text("city_id").references(() => cities.id),
    rating: real("rating"),
    userRatingCount: integer("user_rating_count"),
    priceLevel: integer("price_level"),
    openingHours: jsonb("opening_hours"),
    activityTags: text("activity_tags").array().notNull().default(sql`'{}'`),
    placeFlags: text("place_flags").array().notNull().default(sql`'{}'`),
    refreshedAt: timestamp("refreshed_at", { withTimezone: true }).notNull().defaultNow(), // DM-01
  },
  (t) => ({
    gplaceUnique: uniqueIndex("places_gplace_uq").on(t.googlePlaceId), // DM-01
    geomIdx: index("places_geom_gist").using("gist", t.geom), // DM-03
  }),
);

export const trips = pgTable(
  "trips",
  {
    id: text("id").primaryKey(), // uuidv7 / ULID
    ownerType: text("owner_type").notNull(), // 'user' | 'guest'
    ownerId: text("owner_id").notNull(),
    title: jsonb("title").notNull(),
    status: text("status").notNull().default("generating"),
    locale: text("locale").notNull().default("zh-TW"),
    countryCode: text("country_code").notNull(),
    brief: jsonb("brief").notNull(),
    shareSlug: text("share_slug").unique(), // DM-02, nullable
    startDate: text("start_date"),
    costUsd: doublePrecision("cost_usd"),
    expiresAt: timestamp("expires_at", { withTimezone: true }), // anonymous only (F7-03)
    deletedAt: timestamp("deleted_at", { withTimezone: true }), // DM-05 soft delete
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ owner: index("trips_owner_idx").on(t.ownerType, t.ownerId) }), // DM-02
);

export const tripDays = pgTable("trip_days", {
  id: text("id").primaryKey(),
  tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  dayIndex: integer("day_index").notNull(),
  date: text("date"),
  cityId: text("city_id").references(() => cities.id),
  theme: jsonb("theme").notNull(),
  status: text("status").notNull().default("ok"), // ok | degraded
});

export const tripItems = pgTable("trip_items", {
  id: text("id").primaryKey(),
  dayId: text("day_id").notNull().references(() => tripDays.id, { onDelete: "cascade" }),
  seq: integer("seq").notNull(),
  placeId: text("place_id").references(() => places.id),
  kind: text("kind").notNull(), // place | meal | transfer
  startTime: text("start_time"),
  durationMin: integer("duration_min"),
  locked: boolean("locked").notNull().default(false),
  isAnchor: boolean("is_anchor").notNull().default(false),
  reason: jsonb("reason"),
});

export const tripLegs = pgTable("trip_legs", {
  id: text("id").primaryKey(),
  dayId: text("day_id").notNull().references(() => tripDays.id, { onDelete: "cascade" }),
  fromItemId: text("from_item_id"),
  toItemId: text("to_item_id"),
  mode: text("mode").notNull(),
  durationSec: integer("duration_sec").notNull(),
  distanceM: integer("distance_m").notNull(),
  fare: jsonb("fare"),
  polyline: text("polyline"),
  transitDetails: jsonb("transit_details"),
  isEstimated: boolean("is_estimated").notNull().default(false),
});

export const countryProfiles = pgTable("country_profiles", {
  countryCode: text("country_code").primaryKey(),
  plugTypes: text("plug_types").array().notNull().default(sql`'{}'`),
  voltage: text("voltage"),
  currency: text("currency"),
  visaNotes: jsonb("visa_notes"), // L-09
  tipping: jsonb("tipping"),
  emergencyNumber: text("emergency_number"),
});

export const cityTransitNotes = pgTable("city_transit_notes", {
  cityId: text("city_id").primaryKey().references(() => cities.id),
  passes: jsonb("passes"), // F4-08
  notes: jsonb("notes"),
});

export const tripChecklist = pgTable("trip_checklist", {
  id: text("id").primaryKey(),
  tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  label: jsonb("label").notNull(),
  reason: jsonb("reason").notNull(),
  priority: text("priority").notNull(),
  source: text("source").notNull(), // rule | llm
  ruleId: text("rule_id"),
});

export const tripChecklistState = pgTable(
  "trip_checklist_state",
  {
    tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    checklistId: text("checklist_id").notNull().references(() => tripChecklist.id, { onDelete: "cascade" }),
    checked: boolean("checked").notNull().default(false),
  },
  (t) => ({ pk: primaryKey({ columns: [t.tripId, t.checklistId] }) }),
);

export const tripNotices = pgTable("trip_notices", {
  id: text("id").primaryKey(),
  tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  scope: text("scope").notNull(), // trip | day | item
  scopeId: text("scope_id"),
  severity: text("severity").notNull(),
  text: jsonb("text").notNull(),
  source: text("source").notNull(),
});

export const generationRuns = pgTable("generation_runs", {
  id: text("id").primaryKey(),
  tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  stageTimings: jsonb("stage_timings"),
  llmTokens: jsonb("llm_tokens"),
  mapsCalls: jsonb("maps_calls"),
  resolutionRate: real("resolution_rate"),
  costUsd: doublePrecision("cost_usd"),
  status: text("status").notNull(),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Redis-backed at runtime, mirrored here for durable audit (F7-06). */
export const rateLimits = pgTable(
  "rate_limits",
  {
    subject: text("subject").notNull(), // ip:<addr> | user:<id>
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => ({ pk: primaryKey({ columns: [t.subject, t.windowStart] }) }),
);
