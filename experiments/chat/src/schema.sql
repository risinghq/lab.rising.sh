-- `last` is the number of the newest message. It changes with every message, so
-- each page keeps room for the new version of a row.
CREATE TABLE conversations (
  id int PRIMARY KEY,
  last int NOT NULL DEFAULT 0
) WITH (fillfactor = 70);

CREATE TABLE members (
  conversation int NOT NULL,
  person int NOT NULL,
  read_to int NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation, person)
) WITH (fillfactor = 80);

CREATE INDEX members_by_person ON members (person);

CREATE TABLE messages (
  conversation int NOT NULL,
  number int NOT NULL,
  sender int NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  -- Made by the app before its first try, so a second try is recognised.
  app_id uuid NOT NULL,
  text text NOT NULL,
  PRIMARY KEY (conversation, number),
  UNIQUE (conversation, app_id)
);
