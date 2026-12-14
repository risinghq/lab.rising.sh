CREATE TABLE categories (
  id smallint PRIMARY KEY,
  name text NOT NULL UNIQUE
);

CREATE TABLE places (
  id integer PRIMARY KEY,
  -- Degrees times ten million.
  lat_e7 integer NOT NULL CHECK (lat_e7 BETWEEN -900000000 AND 900000000),
  lng_e7 integer NOT NULL CHECK (lng_e7 BETWEEN -1800000000 AND 1800000000),
  category_id smallint NOT NULL,
  name text NOT NULL
);

-- The stream says which places changed. The follower reads what they are now.
CREATE PUBLICATION places_changed FOR TABLE places (id);
