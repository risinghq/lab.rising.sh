import type { Change } from "./place";

/** What a machine tells its searchers. */
export type ToSearcher = { changes: Change[] } | { ready: true };
