CREATE TABLE drivers (
  id    integer PRIMARY KEY,
  state text NOT NULL DEFAULT 'free' CHECK (state IN ('off', 'free', 'offered', 'busy')),
  -- The ride that the driver was offered, or drives.
  ride  bigint,
  -- The end of the offer. After it the driver counts as free, whatever the state says.
  until timestamptz
) WITH (fillfactor = 70);

CREATE TABLE rides (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rider    integer NOT NULL,
  x        real NOT NULL,
  y        real NOT NULL,
  state    text NOT NULL DEFAULT 'searching' CHECK (state IN ('searching', 'accepted', 'done', 'cancelled', 'nobody')),
  -- The driver who was asked last, and who drives once the state is accepted.
  driver   integer,
  asked_at timestamptz NOT NULL DEFAULT now(),
  -- From this time on, any server may take the ride and look for its next driver.
  look_at  timestamptz NOT NULL DEFAULT now(),
  -- Goes up each time a server takes the ride. A server that was slow cannot use its old turn.
  turn     integer NOT NULL DEFAULT 0
) WITH (fillfactor = 70);

CREATE INDEX rides_to_look_at ON rides (look_at) WHERE state = 'searching';

CREATE TABLE offers (
  ride    bigint NOT NULL,
  driver  integer NOT NULL,
  made_at timestamptz NOT NULL DEFAULT now(),
  answer  text CHECK (answer IN ('yes', 'no')),
  PRIMARY KEY (ride, driver)
);
