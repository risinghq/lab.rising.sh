/** Alibaba's public traces. Both are sorted, so the first rows are a whole set of machines or calls. */
export const MACHINE_USAGE = "https://aliopentrace.oss-cn-beijing.aliyuncs.com/v2018Traces/machine_usage.tar.gz";
export const CALL_GRAPH = "https://aliopentrace.oss-cn-beijing.aliyuncs.com/v2022MicroservicesTraces/CallGraph/CallGraph_0.tar.gz";

/** Rows of machine readings to read. About 7,000 rows make one machine's eight days. */
export const MACHINE_ROWS = Number(Bun.env.MACHINE_ROWS ?? 7_000_000);
/** Rows of calls to read. One file holds three minutes of calls, fewer rows than this. */
export const CALL_ROWS = Number(Bun.env.CALL_ROWS ?? 20_000_000);

/** A block of points packed together, as in Gorilla and Prometheus. */
export const CHUNK_SECONDS = 2 * 3600;
/** A reading every 10 s for a year. */
export const YEAR_POINTS = (365 * 24 * 3600) / 10;
export const SERIES_COUNTS = (Bun.env.SERIES ?? "100000,1000000").split(",").map(Number);
/** Points each series holds when its memory is counted. */
export const POINTS_PER_SERIES = 120;
/** A service needs this many pods, and this many calls, to count in the p99 test. */
export const MIN_PODS = 10;
export const MIN_CALLS = 1000;
export const TRIES = 5;
