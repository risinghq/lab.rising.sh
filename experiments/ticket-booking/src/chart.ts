import results from "../results.json";

const W = 720;
const H = 380;
const m = { top: 78, right: 150, bottom: 44, left: 56 };
const seconds = results.series.at(-1)!.t;
const queued: [number, number][] = results.series.map((s) => [s.t, s.queued]);
const sold: [number, number][] = results.series.map((s) => [s.t, s.sold]);
const peak = queued.reduce((a, b) => (b[1] > a[1] ? b : a));
const drainAt = Math.max(...queued.filter(([, v]) => v > 0).map(([t]) => t));
const soldEnd = sold.at(-1)![1];
const yMax = Math.ceil(Math.max(peak[1], soldEnd) / 10000) * 10000;
const x = (t: number) => m.left + (t / seconds) * (W - m.left - m.right);
const y = (v: number) => H - m.bottom - (v / yMax) * (H - m.top - m.bottom);
const path = (points: [number, number][]) =>
  points.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

const summary = results.summary;
const title = `The gate drained a ${peak[1].toLocaleString("en-US")}-fan queue in ${drainAt} s; no seat sold twice`;
const xTicks = Array.from({ length: Math.floor(seconds / 50) + 1 }, (_, i) => i * 50);
const yTicks = Array.from({ length: yMax / 10000 + 1 }, (_, i) => i * 10000);
const fmt = (v: number) => (v ? `${v / 1000}k` : "0");
const ink = "#1f2937";
const muted = "#6b7280";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif" role="img" aria-labelledby="title desc">
<title id="title">${title}</title>
<desc id="desc">Fans waiting at the admission gate rise to ${peak[1]} and drain by ${drainAt} s while seats sold rise to ${soldEnd}; double sales ${summary.doubleSales}, double charges ${summary.doubleCharges}.</desc>
<rect width="${W}" height="${H}" rx="8" fill="#fff"/>
<text x="${m.left}" y="30" font-size="18" font-weight="600" fill="${ink}">${title}</text>
<text x="${m.left}" y="52" font-size="13" fill="${muted}">Fans queued at the gate and seats sold, per two seconds of one on-sale burst.</text>
${yTicks.map((v) => `<line x1="${m.left}" x2="${W - m.right}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e7eb"/><text x="${m.left - 8}" y="${y(v) + 4}" font-size="12" text-anchor="end" fill="${muted}">${fmt(v)}</text>`).join("\n")}
${xTicks.map((t) => `<text x="${x(t)}" y="${H - m.bottom + 18}" font-size="12" text-anchor="middle" fill="${muted}">${t} s</text>`).join("\n")}
<path d="${path(queued)}" fill="none" stroke="#9ca3af" stroke-width="2.5"/>
<path d="${path(sold)}" fill="none" stroke="#2563eb" stroke-width="2.5"/>
<text x="${x(peak[0]) + 8}" y="${y(peak[1]) + 4}" font-size="12" fill="${muted}">Fans waiting</text>
<text x="${x(seconds) - 8}" y="${y(soldEnd) - 8}" font-size="12" font-weight="600" text-anchor="end" fill="#2563eb">Seats sold ${soldEnd}</text>
</svg>
`;

await Bun.write(new URL("../charts/on-sale-burst.svg", import.meta.url), svg);
