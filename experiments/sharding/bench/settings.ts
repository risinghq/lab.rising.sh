/** Sizes that a trial on a small machine can turn down. */
export const TASKS = Number(Bun.env.TASKS ?? 2_000_000);
export const SECONDS = Number(Bun.env.SECONDS ?? 15);
export const COMPANIES = 10_000;
export const SHARDS = [1, 2, 4];
