CREATE TABLE people (
  id int PRIMARY KEY,
  -- Posts of a famous person stay out of the lists. Readers fetch them.
  famous boolean NOT NULL DEFAULT false
);
CREATE INDEX ON people (id) WHERE famous;

CREATE TABLE follows (
  follower int NOT NULL,
  author int NOT NULL,
  PRIMARY KEY (follower, author),
  CHECK (follower <> author)
);
CREATE INDEX followers ON follows (author, follower);

CREATE TABLE posts (
  -- The time in milliseconds is in the id, so newer posts have higher ids.
  id bigint PRIMARY KEY,
  author int NOT NULL,
  text text NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  in_lists_at timestamptz
);
CREATE INDEX posts_of_author ON posts (author, id) WHERE NOT deleted;

-- Posts that some followers do not have in their lists yet.
CREATE SEQUENCE turns;
CREATE TABLE fan_out (
  post_id bigint PRIMARY KEY,
  author int NOT NULL,
  -- Followers up to this one have it.
  done_to int NOT NULL DEFAULT 0,
  turn bigint NOT NULL DEFAULT nextval('turns')
);
CREATE INDEX ON fan_out (turn);
