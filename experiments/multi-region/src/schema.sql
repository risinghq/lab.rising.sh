CREATE TABLE products (
  id integer PRIMARY KEY,
  name text NOT NULL,
  price integer NOT NULL,
  seller_id integer NOT NULL
);

CREATE TABLE sellers (
  id integer PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE reviews (
  product_id integer NOT NULL,
  number integer NOT NULL,
  stars integer NOT NULL,
  body text NOT NULL,
  PRIMARY KEY (product_id, number)
);

-- Units left of each item. A sale takes one only while one is left.
CREATE TABLE stock (
  item integer PRIMARY KEY,
  units integer NOT NULL CHECK (units >= 0)
);

-- The region names who took the order, so two sides of a split can be added up.
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  item integer NOT NULL,
  region text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
