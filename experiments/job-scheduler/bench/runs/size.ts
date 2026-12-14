import { JOBS, type Lab } from "../lab";

/** What the jobs take on disk. */
export async function size(lab: Lab) {
  const [row] = await lab.sql`
    SELECT pg_table_size('jobs')::float8 AS table, pg_relation_size('jobs_due')::float8 AS due,
      pg_relation_size('jobs_pkey')::float8 AS ids,
      (SELECT avg(pg_column_size(jobs.*))::int FROM jobs TABLESAMPLE SYSTEM (0.01)) AS row`;
  const gb = (bytes: number) => Number((bytes / 1e9).toFixed(2));
  return {
    jobs: JOBS,
    loadSeconds: lab.loadSeconds,
    rowBytes: row.row,
    tableGb: gb(row.table),
    dueIndexGb: gb(row.due),
    idIndexGb: gb(row.ids),
  };
}
