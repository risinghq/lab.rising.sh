// What an account keeps, and how two copies of it become one.
//
// Two browsers can change the same record while neither sees the other. A merge
// gives the same result in any order and any number of times, so every copy
// ends equal. A test holds it to that.

/** A practice run or a drill, as it travels between a browser and the account. */
export interface SyncRecord {
  /** `attempt:ID` or `drill:ID`. */
  key: string;
  changedAt: number;
  /** Null for a run that the reader deleted. */
  body: RecordBody | null;
}

export type RecordBody = AttemptBody | DrillBody;

/** The parts of a run that the merge reads. The rest travels as it is. */
export interface AttemptBody {
  finishedAt?: number;
  seconds: number;
  steps: StepBody[];
}

interface StepBody {
  changedAt?: number;
  seconds: number;
}

/** The parts of a drill that the merge reads. */
export interface DrillBody {
  stars: string[];
  built: boolean;
}

export interface SyncRequest {
  /** The newest change that this browser has seen. */
  since: number;
  records: SyncRecord[];
}

export interface SyncReply {
  /** What changed after `since`, and each sent record that the merge altered. */
  records: SyncRecord[];
  cursor: number;
  /** Ask again: there are more changes after `cursor`. */
  more: boolean;
  /** Keys of new records that found the account full, at `LIMITS.records`. */
  refused: string[];
}

export const LIMITS = {
  /** Characters of one record. */
  record: 64_000,
  records: 500,
  /** Records in one request or reply. */
  batch: 20,
};

const KEY = /^(attempt|drill):[\w-]{1,64}$/;

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function isBody(key: string, body: unknown): boolean {
  if (!isObject(body)) return false;
  if (key.startsWith("drill:")) return Array.isArray(body.stars);
  return (
    typeof body.seconds === "number" && Array.isArray(body.steps) && body.steps.every(isObject)
  );
}

export function isSyncRecord(value: unknown): value is SyncRecord {
  if (!isObject(value) || typeof value.key !== "string" || !KEY.test(value.key)) return false;
  if (!Number.isSafeInteger(value.changedAt)) return false;
  if (value.body === null) return value.key.startsWith("attempt:");
  return isBody(value.key, value.body) && JSON.stringify(value.body).length <= LIMITS.record;
}

/** One text for equal values, whatever the order of their keys. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, part: unknown) =>
    isObject(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  );
}

export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** The later value. Equal times need a rule that both sides apply alike. */
function later<T>(a: T, aTime: number, b: T, bTime: number): T {
  if (aTime !== bTime) return aTime > bTime ? a : b;
  return canonical(a) >= canonical(b) ? a : b;
}

function mergeStep(a: StepBody, b: StepBody): StepBody {
  const { seconds: aSeconds, ...aRest } = a;
  const { seconds: bSeconds, ...bRest } = b;
  return {
    ...later(aRest, a.changedAt ?? 0, bRest, b.changedAt ?? 0),
    seconds: Math.max(aSeconds, bSeconds),
  };
}

function mergeAttempt(a: AttemptBody, aTime: number, b: AttemptBody, bTime: number): AttemptBody {
  const { steps: aSteps, seconds: aSeconds, finishedAt: aEnd, ...aRest } = a;
  const { steps: bSteps, seconds: bSeconds, finishedAt: bEnd, ...bRest } = b;
  const ends = [aEnd, bEnd].filter((end) => end !== undefined);
  const [long, short] = aSteps.length >= bSteps.length ? [aSteps, bSteps] : [bSteps, aSteps];
  return {
    ...later(aRest, aTime, bRest, bTime),
    seconds: Math.max(aSeconds, bSeconds),
    ...(ends.length > 0 && { finishedAt: Math.min(...ends) }),
    // Each step on its own, so two devices can work on different steps.
    steps: long.map((step, i) => {
      const other = short[i];
      return other ? mergeStep(step, other) : step;
    }),
  };
}

function mergeDrill(a: DrillBody, aTime: number, b: DrillBody, bTime: number): DrillBody {
  const { stars: aStars, built: aBuilt, ...aRest } = a;
  const { stars: bStars, built: bBuilt, ...bRest } = b;
  return {
    ...later(aRest, aTime, bRest, bTime),
    // A star is never lost.
    stars: [...new Set([...aStars, ...bStars])].sort(),
    built: aBuilt || bBuilt,
  };
}

export function mergeRecords(a: SyncRecord, b: SyncRecord): SyncRecord {
  const changedAt = Math.max(a.changedAt, b.changedAt);
  // A deleted run stays deleted, whatever another browser still writes to it.
  if (!a.body || !b.body) return { key: a.key, changedAt, body: null };
  const body = a.key.startsWith("drill:")
    ? mergeDrill(a.body as DrillBody, a.changedAt, b.body as DrillBody, b.changedAt)
    : mergeAttempt(a.body as AttemptBody, a.changedAt, b.body as AttemptBody, b.changedAt);
  return { key: a.key, changedAt, body };
}

/** The time of a change. It moves forward even when the device's clock does not. */
export const stamp = (previous = 0) => Math.max(Date.now(), previous + 1);
