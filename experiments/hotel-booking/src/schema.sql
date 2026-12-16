CREATE TABLE hotels (
  id integer PRIMARY KEY,
  city integer NOT NULL
);
CREATE INDEX hotels_city ON hotels (city);

-- Guests book a kind of room, not a room. The desk gives out room numbers on arrival.
CREATE TABLE room_types (
  id integer PRIMARY KEY,
  hotel_id integer NOT NULL REFERENCES hotels,
  rooms integer NOT NULL
);
CREATE INDEX room_types_hotel ON room_types (hotel_id);

-- One row for each kind of room and night: how many there are and how many are sold.
CREATE TABLE inventory (
  room_type_id integer NOT NULL,
  night date NOT NULL,
  rooms integer NOT NULL,
  sold integer NOT NULL DEFAULT 0,
  price integer NOT NULL,
  PRIMARY KEY (room_type_id, night),
  CONSTRAINT not_oversold CHECK (sold <= rooms)
);

CREATE TABLE bookings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_type_id integer NOT NULL,
  first_night date NOT NULL,
  nights integer NOT NULL,
  guest bigint NOT NULL
);
