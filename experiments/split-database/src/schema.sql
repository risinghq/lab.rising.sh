CREATE TABLE tasks (
  -- Random, so the id alone does not say which shard holds the task.
  id bigint PRIMARY KEY,
  company int NOT NULL,
  -- One of 1,024. It follows from the company, or from the company and project for a company split further.
  part smallint NOT NULL,
  project int NOT NULL,
  title text NOT NULL,
  done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tasks_of_a_company ON tasks (company, created_at DESC);
CREATE INDEX tasks_of_a_part ON tasks (part, id);

-- A row written on the old shard after writes to a part stop. When the new shard has it, it has every earlier change too.
CREATE TABLE marks (id int PRIMARY KEY);
