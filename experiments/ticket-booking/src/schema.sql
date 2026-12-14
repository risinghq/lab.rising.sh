-- A seat whose hold ran out is free by the clock. No job has to change the row.
CREATE TABLE seats (
  event_id integer NOT NULL,
  seat_id integer NOT NULL,
  section integer NOT NULL,
  state text NOT NULL DEFAULT 'free' CHECK (state IN ('free', 'held', 'paying', 'sold')),
  order_id bigint,
  -- Only a held seat has an end. A seat that is being paid has none.
  held_until timestamptz,
  PRIMARY KEY (event_id, seat_id),
  CHECK ((state = 'free') = (order_id IS NULL)),
  CHECK ((state = 'held') = (held_until IS NOT NULL))
) WITH (fillfactor = 50);
CREATE INDEX seats_section ON seats (event_id, section);

-- The row to lock before counting what a fan holds.
CREATE TABLE fans (
  event_id integer NOT NULL,
  fan_id bigint NOT NULL,
  holds integer NOT NULL DEFAULT 1,
  PRIMARY KEY (event_id, fan_id)
);

CREATE TABLE orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id integer NOT NULL,
  fan_id bigint NOT NULL,
  seat_ids integer[] NOT NULL,
  state text NOT NULL DEFAULT 'holding'
    CHECK (state IN ('holding', 'paying', 'sold', 'released', 'expired', 'refunded')),
  held_until timestamptz NOT NULL
);
CREATE INDEX orders_of_fan ON orders (event_id, fan_id);
CREATE INDEX orders_holding ON orders (held_until) WHERE state = 'holding';

CREATE TABLE payments (
  -- The order and the number of the try. The bank charges a key once.
  key text PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES orders,
  asked_at timestamptz NOT NULL DEFAULT now(),
  answer text CHECK (answer IN ('yes', 'no')),
  refund text CHECK (refund IN ('owed', 'done'))
);
CREATE INDEX payments_of_order ON payments (order_id);
CREATE INDEX payments_open ON payments (asked_at) WHERE answer IS NULL;
CREATE INDEX payments_owed ON payments (asked_at) WHERE refund = 'owed';

-- Emails to send, written with the change that they tell about.
CREATE TABLE outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES orders,
  kind text NOT NULL CHECK (kind IN ('tickets', 'refund'))
);
