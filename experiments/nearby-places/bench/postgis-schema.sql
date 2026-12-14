CREATE EXTENSION postgis;

CREATE TABLE spots (
  id integer PRIMARY KEY,
  category_id smallint NOT NULL,
  position geography(Point, 4326) NOT NULL,
  name text NOT NULL
);
