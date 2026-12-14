/**
 * Draws the runaway key's cumulative allowed requests against its budget from
 * results.json, as an SVG the README embeds. GitHub, agents and the site all
 * read the same file. Run after simulate.
 */
import results from "../results.json";

const CHANGE_AT = 60;
const before = { capacity: 100, rate: 100 / 60 };
const after = { rate: 10 / 60 };

// Budget by the end of second t. The bucket is drained at the change, so after
// it only the lowered refill rate adds to the budget.
function budget(t: number): number {
  if (t <= CHANGE_AT) return before.capacity + before.rate * t;
  return before.capacity + before.rate * CHANGE_AT + after.rate * (t - CHANGE_AT);
}

function cumulative(values: number[]): number[] {
  let total = 0;
  return values.map((v) => (total += v));
}

const W = 720;
const H = 380;
const m = { top: 78, right: 150, bottom: 44, left: 52 };
const seconds = results.series.length;
const yMax = 250;
const x = (t: number) => m.left + (t / seconds) * (W - m.left - m.right);
const y = (v: number) => H - m.bottom - (v / yMax) * (H - m.top - m.bottom);
const path = (points: [number, number][]) =>
  points.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

const allowed = cumulative(results.series.map((s) => s.runawayAllowed));
const allowedPoints: [number, number][] = [[0, 0], ...allowed.map((v, i) => [i + 1, v] as [number, number])];
const budgetPoints: [number, number][] = Array.from({ length: seconds + 1 }, (_, t) => [t, budget(t)]);
const end = allowed.at(-1)!;
const endBudget = Math.round(budget(seconds));

const xTicks = [0, 20, 40, 60, 80, 100, 120];
const yTicks = [0, 50, 100, 150, 200, 250];
const ink = "#1f2937";
const muted = "#6b7280";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif" role="img" aria-labelledby="title desc">
<title id="title">The runaway key never went over its budget</title>
<desc id="desc">Cumulative requests allowed for a key sending 5,000 a second: ${allowed[CHANGE_AT - 1]} by 60 s against a budget of 200, and ${end} by 120 s against ${endBudget} after support lowered the limit.</desc>
<rect width="${W}" height="${H}" rx="8" fill="#fff"/>
<text x="${m.left}" y="30" font-size="18" font-weight="600" fill="${ink}">The runaway key never went over its budget</text>
<text x="${m.left}" y="52" font-size="13" fill="${muted}">Requests allowed, cumulative, while the key sent 5,000 a second through 30 servers.</text>
${yTicks.map((v) => `<line x1="${m.left}" x2="${W - m.right}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e7eb"/><text x="${m.left - 8}" y="${y(v) + 4}" font-size="12" text-anchor="end" fill="${muted}">${v}</text>`).join("\n")}
${xTicks.map((t) => `<text x="${x(t)}" y="${H - m.bottom + 18}" font-size="12" text-anchor="middle" fill="${muted}">${t} s</text>`).join("\n")}
<line x1="${x(CHANGE_AT)}" x2="${x(CHANGE_AT)}" y1="${m.top - 6}" y2="${H - m.bottom}" stroke="${muted}" stroke-dasharray="2 3"/>
<text x="${x(CHANGE_AT) + 6}" y="${m.top + 6}" font-size="12" fill="${ink}">Support lowers the limit to 10 a minute</text>
<path d="${path(budgetPoints)}" fill="none" stroke="#9ca3af" stroke-width="2" stroke-dasharray="6 4"/>
<path d="${path(allowedPoints)}" fill="none" stroke="#2563eb" stroke-width="2.5"/>
<text x="${x(seconds) + 8}" y="${y(endBudget) - 6}" font-size="12" fill="${muted}">Budget ${endBudget}</text>
<text x="${x(seconds) + 8}" y="${y(end) + 12}" font-size="12" font-weight="600" fill="#2563eb">Allowed ${end}</text>
<text x="${x(18)}" y="${y(budget(18)) - 10}" font-size="12" fill="${muted}">100 at once, then 100 a minute</text>
</svg>
`;

await Bun.write(new URL("../charts/runaway-budget.svg", import.meta.url), svg);
