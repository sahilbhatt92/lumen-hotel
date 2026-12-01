export const ROLE_NAMES = ["lumen_actions", "lumen_search", "lumen_auth"] as const;

export const SCHEMA_SQL = `
CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS search;
CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS ops.property (
  id text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL,
  address text NOT NULL
);

CREATE TABLE IF NOT EXISTS ops.house (
  id integer PRIMARY KEY,
  business_date text NOT NULL,
  revision integer NOT NULL,
  next_reservation integer NOT NULL,
  next_request integer NOT NULL,
  next_guest integer NOT NULL
);

CREATE TABLE IF NOT EXISTS ops.rooms (
  id text PRIMARY KEY,
  number text NOT NULL UNIQUE,
  floor integer NOT NULL,
  type text NOT NULL,
  status text NOT NULL,
  features text[] NOT NULL,
  ordinal integer NOT NULL
);

CREATE TABLE IF NOT EXISTS ops.guests (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  loyalty_tier text NOT NULL,
  notes text NOT NULL,
  ordinal integer NOT NULL
);

CREATE TABLE IF NOT EXISTS ops.reservations (
  id text PRIMARY KEY,
  guest_id text NOT NULL REFERENCES ops.guests (id),
  room_number text REFERENCES ops.rooms (number),
  status text NOT NULL,
  arrival text NOT NULL,
  departure text NOT NULL,
  adults integer NOT NULL,
  rate_plan text NOT NULL,
  notes text NOT NULL,
  balance_cents integer NOT NULL,
  fee_waived boolean NOT NULL DEFAULT false,
  ordinal integer NOT NULL
);

ALTER TABLE ops.reservations ADD COLUMN IF NOT EXISTS fee_waived boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS reservations_active_room
  ON ops.reservations (room_number)
  WHERE status IN ('confirmed', 'in_house') AND room_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS ops.staff_requests (
  id text PRIMARY KEY,
  kind text NOT NULL,
  status text NOT NULL,
  room_number text REFERENCES ops.rooms (number),
  guest_id text REFERENCES ops.guests (id),
  summary text NOT NULL,
  created_at text NOT NULL,
  ordinal integer NOT NULL
);

CREATE TABLE IF NOT EXISTS ops.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff_id text NOT NULL,
  staff_name text NOT NULL,
  role text NOT NULL,
  command text NOT NULL,
  ok boolean NOT NULL,
  message text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth.staff (
  id text PRIMARY KEY,
  username text NOT NULL UNIQUE,
  name text NOT NULL,
  role text NOT NULL,
  password_hash text NOT NULL
);

CREATE OR REPLACE VIEW search.property AS
  SELECT id, name, city, address FROM ops.property;

CREATE OR REPLACE VIEW search.house AS
  SELECT id, business_date, revision, next_reservation, next_request, next_guest FROM ops.house;

CREATE OR REPLACE VIEW search.rooms AS
  SELECT id, number, floor, type, status, features, ordinal FROM ops.rooms;

CREATE OR REPLACE VIEW search.guests AS
  SELECT id, name, email, phone, loyalty_tier, notes, ordinal FROM ops.guests;

CREATE OR REPLACE VIEW search.reservations AS
  SELECT id, guest_id, room_number, status, arrival, departure, adults, rate_plan, notes, balance_cents, fee_waived, ordinal
  FROM ops.reservations;

CREATE OR REPLACE VIEW search.staff_requests AS
  SELECT id, kind, status, room_number, guest_id, summary, created_at, ordinal
  FROM ops.staff_requests;
`;

export const GRANTS_SQL = `
GRANT USAGE ON SCHEMA ops TO lumen_actions;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ops TO lumen_actions;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ops TO lumen_actions;

GRANT USAGE ON SCHEMA search TO lumen_search;
GRANT SELECT ON ALL TABLES IN SCHEMA search TO lumen_search;

GRANT USAGE ON SCHEMA auth TO lumen_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA auth TO lumen_auth;

REVOKE ALL ON SCHEMA ops FROM lumen_search;
REVOKE ALL ON SCHEMA auth FROM lumen_search;
REVOKE ALL ON SCHEMA ops FROM lumen_auth;
REVOKE ALL ON SCHEMA search FROM lumen_auth;
REVOKE ALL ON SCHEMA search FROM lumen_actions;
REVOKE ALL ON SCHEMA auth FROM lumen_actions;
`;
