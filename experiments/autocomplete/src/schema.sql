-- One row for each article and hour, as read from the files. Loaded once and thrown away.
CREATE UNLOGGED TABLE views (hour smallint NOT NULL, q text NOT NULL, n int NOT NULL);

-- What people looked for on one day, and how often. "C" order keeps every beginning
-- in one range of the index, so "ca" is the range from "ca" to "ca" + the last letter.
CREATE TABLE searches (q text COLLATE "C" PRIMARY KEY, n bigint NOT NULL);

-- The five most looked-for searches for each beginning, made each night.
CREATE TABLE suggestions (
  prefix text COLLATE "C" PRIMARY KEY,
  top text[] NOT NULL,
  counts bigint[] NOT NULL
);

-- Searches of the last hour that rise fast, counted apart from the day.
CREATE TABLE risers (q text COLLATE "C" PRIMARY KEY, n int NOT NULL);
