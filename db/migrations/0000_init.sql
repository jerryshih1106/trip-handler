-- Wayfare initial schema (§5). Generated shape; regenerate with
--   pnpm --filter @wayfare/db generate
-- once a toolchain is available. This file is the hand-authored bootstrap so the
-- DB can be stood up before drizzle-kit runs.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  locale text NOT NULL DEFAULT 'zh-TW',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE guests (
  id text PRIMARY KEY,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  upgraded_user_id text REFERENCES users(id)
);

CREATE TABLE cities (
  id text PRIMARY KEY,
  country_code text NOT NULL,
  name_local text NOT NULL,
  name_zh_tw text NOT NULL,
  name_en text NOT NULL,
  center geography(Point,4326) NOT NULL,
  timezone text NOT NULL,
  supported boolean NOT NULL DEFAULT false
);
CREATE INDEX cities_country_idx ON cities (country_code);

CREATE TABLE places (
  id text PRIMARY KEY,
  google_place_id text NOT NULL,
  name_local text NOT NULL,
  name_zh_tw text NOT NULL,
  name_en text NOT NULL,
  geom geography(Point,4326) NOT NULL,
  city_id text REFERENCES cities(id),
  rating real,
  user_rating_count integer,
  price_level integer,
  opening_hours jsonb,
  activity_tags text[] NOT NULL DEFAULT '{}',
  place_flags text[] NOT NULL DEFAULT '{}',
  refreshed_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX places_gplace_uq ON places (google_place_id);
CREATE INDEX places_geom_gist ON places USING gist (geom);

CREATE TABLE trips (
  id text PRIMARY KEY,
  owner_type text NOT NULL,
  owner_id text NOT NULL,
  title jsonb NOT NULL,
  status text NOT NULL DEFAULT 'generating',
  locale text NOT NULL DEFAULT 'zh-TW',
  country_code text NOT NULL,
  brief jsonb NOT NULL,
  share_slug text UNIQUE,
  start_date text,
  cost_usd double precision,
  expires_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trips_owner_idx ON trips (owner_type, owner_id);

CREATE TABLE trip_days (
  id text PRIMARY KEY,
  trip_id text NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  day_index integer NOT NULL,
  date text,
  city_id text REFERENCES cities(id),
  theme jsonb NOT NULL,
  status text NOT NULL DEFAULT 'ok'
);

CREATE TABLE trip_items (
  id text PRIMARY KEY,
  day_id text NOT NULL REFERENCES trip_days(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  place_id text REFERENCES places(id),
  kind text NOT NULL,
  start_time text,
  duration_min integer,
  locked boolean NOT NULL DEFAULT false,
  is_anchor boolean NOT NULL DEFAULT false,
  reason jsonb
);

CREATE TABLE trip_legs (
  id text PRIMARY KEY,
  day_id text NOT NULL REFERENCES trip_days(id) ON DELETE CASCADE,
  from_item_id text,
  to_item_id text,
  mode text NOT NULL,
  duration_sec integer NOT NULL,
  distance_m integer NOT NULL,
  fare jsonb,
  polyline text,
  transit_details jsonb,
  is_estimated boolean NOT NULL DEFAULT false
);

CREATE TABLE country_profiles (
  country_code text PRIMARY KEY,
  plug_types text[] NOT NULL DEFAULT '{}',
  voltage text,
  currency text,
  visa_notes jsonb,
  tipping jsonb,
  emergency_number text
);

CREATE TABLE city_transit_notes (
  city_id text PRIMARY KEY REFERENCES cities(id),
  passes jsonb,
  notes jsonb
);

CREATE TABLE trip_checklist (
  id text PRIMARY KEY,
  trip_id text NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  category text NOT NULL,
  label jsonb NOT NULL,
  reason jsonb NOT NULL,
  priority text NOT NULL,
  source text NOT NULL,
  rule_id text
);

CREATE TABLE trip_checklist_state (
  trip_id text NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  checklist_id text NOT NULL REFERENCES trip_checklist(id) ON DELETE CASCADE,
  checked boolean NOT NULL DEFAULT false,
  PRIMARY KEY (trip_id, checklist_id)
);

CREATE TABLE trip_notices (
  id text PRIMARY KEY,
  trip_id text NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  scope text NOT NULL,
  scope_id text,
  severity text NOT NULL,
  text jsonb NOT NULL,
  source text NOT NULL
);

CREATE TABLE generation_runs (
  id text PRIMARY KEY,
  trip_id text NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  stage_timings jsonb,
  llm_tokens jsonb,
  maps_calls jsonb,
  resolution_rate real,
  cost_usd double precision,
  status text NOT NULL,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rate_limits (
  subject text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (subject, window_start)
);

-- F7-04: guest → user merge as a single idempotent transaction.
CREATE OR REPLACE FUNCTION merge_guest_into_user(p_guest_id text, p_user_id text)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE moved integer;
BEGIN
  UPDATE trips
     SET owner_type = 'user', owner_id = p_user_id, expires_at = NULL
   WHERE owner_type = 'guest' AND owner_id = p_guest_id;
  GET DIAGNOSTICS moved = ROW_COUNT;

  UPDATE guests
     SET upgraded_user_id = p_user_id
   WHERE id = p_guest_id AND upgraded_user_id IS DISTINCT FROM p_user_id;

  RETURN moved;
END;
$$;
