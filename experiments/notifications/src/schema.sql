-- What a customer wants. Without a row, the customer gets the message.
CREATE TABLE choices (
  customer int NOT NULL,
  kind text NOT NULL,
  wanted boolean NOT NULL,
  PRIMARY KEY (customer, kind)
);

CREATE TABLE addresses (
  channel text NOT NULL,
  customer int NOT NULL,
  address text NOT NULL,
  dead_at timestamptz,
  PRIMARY KEY (channel, customer)
);

CREATE TYPE message_state AS ENUM ('waiting', 'sent', 'dropped', 'failed');

-- A message is also the job of sending it.
CREATE TABLE messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer int NOT NULL,
  kind text NOT NULL,
  channel text NOT NULL,
  queue text NOT NULL,
  content jsonb NOT NULL,
  -- The same request twice makes one message.
  request_key text UNIQUE,
  state message_state NOT NULL DEFAULT 'waiting',
  reason text,
  tries int NOT NULL DEFAULT 0,
  -- Also the end of the loan, while a worker has the message.
  due_at timestamptz NOT NULL DEFAULT now(),
  -- A code that arrives after this is useless.
  ends_at timestamptz,
  -- Likes of one photo share a message as long as it collects.
  about text,
  collecting boolean NOT NULL DEFAULT false,
  count int NOT NULL DEFAULT 1,
  made_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_due ON messages (queue, due_at) WHERE state = 'waiting';
CREATE INDEX messages_about ON messages (about, made_at) WHERE about IS NOT NULL;
CREATE UNIQUE INDEX messages_collecting ON messages (about) WHERE collecting AND state = 'waiting';

CREATE TABLE campaigns (
  id int PRIMARY KEY,
  content jsonb NOT NULL,
  -- Every customer up to this one has a message.
  reached int NOT NULL DEFAULT 0,
  done boolean NOT NULL DEFAULT false
);
