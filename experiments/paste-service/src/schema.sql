-- `n` is the number a counter would have given the paste. Only the bot's test reads it.
CREATE TABLE pastes (
  id text PRIMARY KEY,
  n bigint NOT NULL,
  owner integer NOT NULL,
  created timestamptz NOT NULL,
  expires timestamptz,
  size integer NOT NULL,
  body text
);
CREATE INDEX pastes_owner ON pastes (owner, created DESC);
