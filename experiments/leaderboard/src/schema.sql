-- The table that the board is rebuilt from. The server writes it after each match.
CREATE TABLE players (
  id int PRIMARY KEY,
  points int NOT NULL,
  score bigint NOT NULL
);
