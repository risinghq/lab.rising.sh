-- The last scan to arrive, whatever it says.
CREATE TABLE latest (
  parcel_id bigint PRIMARY KEY,
  kind smallint NOT NULL,
  scanned_at timestamptz NOT NULL
);

-- Every scan as it arrives, with nothing to tell a scan sent twice.
CREATE TABLE scans_any (
  parcel_id bigint NOT NULL,
  kind smallint NOT NULL,
  scanned_at timestamptz NOT NULL,
  arrived_at timestamptz NOT NULL
);
CREATE INDEX scans_any_parcel ON scans_any (parcel_id, scanned_at);

-- Every scan once, by the id its device gave it.
CREATE TABLE scans (
  scan_id bigint PRIMARY KEY,
  parcel_id bigint NOT NULL,
  kind smallint NOT NULL,
  scanned_at timestamptz NOT NULL,
  arrived_at timestamptz NOT NULL
);
CREATE INDEX scans_parcel ON scans (parcel_id, scanned_at);

-- The newest scan of each parcel by the time it was made, and the history the customer sees.
CREATE TABLE parcels (
  parcel_id bigint PRIMARY KEY,
  kind smallint NOT NULL,
  scanned_at timestamptz NOT NULL,
  answer jsonb
);

-- Messages to send to customers, written with the scan that causes them.
CREATE TABLE outbox (
  id bigserial PRIMARY KEY,
  parcel_id bigint NOT NULL,
  scanned_ms bigint NOT NULL,
  due_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_due ON outbox (due_at);

-- What the readers run asks: many parcels, their scans in the order they arrived.
CREATE TABLE read_scans (
  parcel_id bigint NOT NULL,
  kind smallint NOT NULL,
  scanned_at timestamptz NOT NULL
);
CREATE TABLE read_parcels (
  parcel_id bigint PRIMARY KEY,
  answer text NOT NULL
);
