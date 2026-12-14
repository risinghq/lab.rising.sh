import { Connection } from "./connection";
import { Fifo } from "./fifo";
import { Histogram } from "./histogram";

export interface LoaderSettings<Traffic = unknown> {
  index: number;
  port: number;
  connections: number;
  perSecond: number;
  warmSeconds: number;
  seconds: number;
  /** What the experiment needs to make its requests. */
  traffic: Traffic;
}

export interface LoaderResult {
  statuses: Record<string, number>;
  /** From the moment a request was due until its answer was complete. */
  latency: number[];
  /** How late this process was to look at a request that was due. */
  lag: number[];
}

/** Makes the next request to send, when the load has run for `elapsedMs`. */
export type NextRequest = (elapsedMs: number) => Buffer;

/**
 * Connections to one address. There are about 28,000 ports to come from, and the
 * kernel takes longer to find a free one when most are in use.
 */
const PER_ADDRESS = 5000;
const OPENING_AT_ONCE = 100;
const LAST_ANSWERS_MS = 5000;

/** One load process. It opens its connections, waits for the start, and reports what it saw. */
export async function runLoader<Traffic>(
  traffic: (settings: LoaderSettings<Traffic>) => NextRequest,
): Promise<void> {
  const settings: LoaderSettings<Traffic> = JSON.parse(Bun.env.LOADER!);
  const started = new Promise<number>((resolve) =>
    process.once("message", resolve),
  );
  const nextRequest = traffic(settings);
  const connections = await openConnections(settings);
  process.send!("ready");
  process.send!(await run(settings, nextRequest, connections, await started));
}

async function openConnections({
  index,
  port,
  connections,
}: LoaderSettings): Promise<Fifo<Connection>> {
  const idle = new Fifo<Connection>();
  const address = (n: number) =>
    `127.0.${index + 1}.${1 + Math.floor(n / PER_ADDRESS)}`;
  for (let n = 0; n < connections; n += OPENING_AT_ONCE) {
    const count = Math.min(OPENING_AT_ONCE, connections - n);
    const opening = Array.from({ length: count }, (_, i) =>
      Connection.open(address(n + i), port),
    );
    for (const connection of await Promise.all(opening)) idle.add(connection);
  }
  return idle;
}

/**
 * Sends requests at a fixed rate, whether or not earlier ones were answered. A
 * request waits for a free connection, and that wait counts in its latency.
 */
async function run(
  { perSecond, warmSeconds, seconds }: LoaderSettings,
  nextRequest: NextRequest,
  idle: Fifo<Connection>,
  startAt: number,
): Promise<LoaderResult> {
  const total = Math.round(perSecond * (warmSeconds + seconds));
  const firstCounted = Math.round(perSecond * warmSeconds);
  const latency = new Histogram();
  const lag = new Histogram();
  const statuses: Record<string, number> = {};
  const waiting = new Fifo<{ n: number; request: Buffer }>();
  let answered = 0;

  const elapsedMs = () => performance.timeOrigin + performance.now() - startAt;
  const dueMs = (n: number) => (n / perSecond) * 1000;

  const send = (connection: Connection, n: number, request: Buffer) =>
    connection.send(request, (status) => {
      answered++;
      if (n >= firstCounted) {
        latency.add(elapsedMs() - dueMs(n));
        statuses[status] = (statuses[status] ?? 0) + 1;
      }
      const next = waiting.take();
      if (next) send(connection, next.n, next.request);
      else idle.add(connection);
    });

  for (let n = 0; n < total;) {
    const now = elapsedMs();
    const due = Math.min(total, Math.floor((now / 1000) * perSecond) + 1);
    for (; n < due; n++) {
      if (n >= firstCounted) lag.add(now - dueMs(n));
      const request = nextRequest(now);
      const connection = idle.take();
      if (connection) send(connection, n, request);
      else waiting.add({ n, request });
    }
    await nextTurn();
  }

  const end = elapsedMs() + LAST_ANSWERS_MS;
  while (answered < total && elapsedMs() < end) await nextTurn();
  const missing = total - firstCounted - latency.count;
  for (let i = 0; i < missing; i++) latency.add(LAST_ANSWERS_MS);
  if (missing > 0) statuses.unanswered = missing;
  return { statuses, latency: latency.buckets, lag: lag.buckets };
}

// Lets the answers that are waiting come in before more requests go out.
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));
