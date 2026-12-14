CREATE TABLE payments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id bigint NOT NULL,
  -- What the customer's page sent. A repeat of the request has the same one.
  request_key text NOT NULL UNIQUE,
  amount bigint NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL,
  state text NOT NULL DEFAULT 'started' CHECK (state IN ('started', 'unknown', 'paid', 'refused')),
  started_at timestamptz NOT NULL DEFAULT now(),
  -- When a worker takes care of it, if there is no result by then.
  ask_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX one_payment_for_an_order ON payments (order_id) WHERE state <> 'refused';
CREATE INDEX payments_without_a_result ON payments (ask_at) WHERE state IN ('started', 'unknown');

CREATE TABLE refunds (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payment_id bigint NOT NULL REFERENCES payments,
  request_key text NOT NULL UNIQUE,
  amount bigint NOT NULL CHECK (amount > 0),
  state text NOT NULL DEFAULT 'started' CHECK (state IN ('started', 'done')),
  ask_at timestamptz NOT NULL
);

CREATE INDEX refunds_of_a_payment ON refunds (payment_id);
CREATE INDEX refunds_without_a_result ON refunds (ask_at) WHERE state = 'started';

-- What the card company told us, under the id that it gave.
CREATE TABLE events (
  id text PRIMARY KEY,
  payment_id bigint NOT NULL,
  result text NOT NULL CHECK (result IN ('paid', 'refused')),
  received_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz
);

CREATE INDEX events_to_apply ON events (received_at) WHERE applied_at IS NULL;

-- The books. The lines of one movement arrive together and sum to zero.
CREATE SEQUENCE movements;
CREATE TABLE entries (
  movement bigint NOT NULL,
  account text NOT NULL,
  amount bigint NOT NULL,
  currency char(3) NOT NULL,
  payment_id bigint NOT NULL,
  reason text NOT NULL,
  written_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (movement, account)
);

CREATE INDEX entries_of_a_payment ON entries (payment_id);

CREATE FUNCTION refuse_uneven_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT FROM added GROUP BY movement, currency HAVING sum(amount) <> 0) THEN
    RAISE EXCEPTION 'A movement does not sum to zero';
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER even_movements AFTER INSERT ON entries
  REFERENCING NEW TABLE AS added
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_uneven_movement();

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'An entry is never changed. Add one that corrects it';
END $$;

CREATE TRIGGER entries_stay BEFORE UPDATE OR DELETE ON entries
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
