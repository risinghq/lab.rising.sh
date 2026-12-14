CREATE TABLE jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id integer NOT NULL,
  task text NOT NULL,
  input text NOT NULL,
  -- The first time on the team's clock, the step and the zone. All three are
  -- empty for a job that runs once.
  first_at timestamp,
  every interval,
  zone text,
  -- An exact job starts before the ones that may wait.
  exact boolean NOT NULL DEFAULT true,
  -- Empty when nothing more is planned.
  next_run timestamptz,
  running boolean NOT NULL DEFAULT false,
  -- Its time came again while the last run was still working.
  again boolean NOT NULL DEFAULT false
);
CREATE INDEX jobs_due ON jobs (exact, next_run) WHERE next_run IS NOT NULL;

-- A row for each worker machine that is alive. A machine that was given up
-- joins again under a new id, so an old id never becomes valid again.
CREATE TABLE workers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alive_until timestamptz NOT NULL
);

CREATE TABLE runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id bigint NOT NULL,
  exact boolean NOT NULL,
  planned_at timestamptz NOT NULL,
  try integer NOT NULL DEFAULT 0,
  -- Who works on it now. Deleting the machine frees its runs, and a deleted
  -- machine cannot take one.
  worker bigint REFERENCES workers ON DELETE SET NULL,
  started_at timestamptz,
  ended_at timestamptz,
  result text
);
CREATE INDEX runs_free ON runs (exact, planned_at) WHERE worker IS NULL AND ended_at IS NULL;
CREATE INDEX runs_held ON runs (worker) WHERE worker IS NOT NULL;

-- Counts from the first time and not from the last one. A night without 2:30
-- moves one run to 3:30, and the next night is at 2:30 again.
CREATE FUNCTION next_time(first_at timestamp, every interval, zone text, after timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE RETURN (
  first_at + every * (floor(
    extract(epoch FROM (after AT TIME ZONE zone) - first_at) / extract(epoch FROM every)
  )::int + 1)
) AT TIME ZONE zone;
