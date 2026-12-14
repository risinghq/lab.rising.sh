/** The search stops when the rate that fails is this close to the one that passes. */
const CLOSE_ENOUGH = 1.05;
const REST_MS = 1000;
const LOWEST_RATE = 50;

export interface Probed {
  perSecond: number;
  passed: boolean;
}

export interface Capacity<Result extends Probed> {
  /** The highest rate that passed. */
  best: Result | null;
  /** The lowest rate that failed. */
  failed: Result | null;
  probes: number;
}

/** Doubles the load until a probe fails, then narrows the gap. */
export async function capacity<Result extends Probed>(
  probe: (perSecond: number) => Promise<Result>,
  from = 4000,
): Promise<Capacity<Result>> {
  let best: Result | null = null;
  let failed: Result | null = null;
  let probes = 0;
  let perSecond = from;
  while (!best || !failed || failed.perSecond / best.perSecond > CLOSE_ENOUGH) {
    const result = await probe(perSecond);
    probes++;
    report(result);
    if (result.passed) best = result;
    else failed = result;
    perSecond = next(best?.perSecond, failed?.perSecond);
    if (perSecond < LOWEST_RATE) break;
    await Bun.sleep(REST_MS);
  }
  return { best, failed, probes };
}

function next(passed: number | undefined, failed: number | undefined): number {
  if (!failed) return passed! * 2;
  if (!passed) return Math.round(failed / 2);
  return Math.round(Math.sqrt(passed * failed));
}

function report({ perSecond, passed, ...rest }: Probed): void {
  console.log(
    `  ${passed ? "pass" : "FAIL"} ${perSecond}/s ${JSON.stringify(rest)}`,
  );
}
