import type { Lab } from "../lab";

/** How often each stock's best bid or offer changed: the messages a market-data feed must send. */
export async function feed(lab: Lab) {
  return lab.stocks.map(({ symbol, topChanges }) => {
    const busy = topChanges.filter((count) => count > 0).sort((a, b) => a - b);
    const at = (share: number) => busy[Math.min(busy.length - 1, Math.floor(busy.length * share))] ?? 0;
    return {
      symbol,
      day: topChanges.reduce((total, count) => total + count, 0),
      secondsWithChanges: busy.length,
      median: at(0.5),
      p99: at(0.99),
      busiest: busy.at(-1) ?? 0,
    };
  });
}
