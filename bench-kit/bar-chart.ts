export interface Bar {
  label: string;
  value: number;
  /** The value as a reader would say it, shown at the right edge. */
  said: string;
}

export interface BarChart {
  title: string;
  subtitle: string;
  description: string;
  bars: Bar[];
  /** Bars that reach the target are blue, and the others are grey. Without one, all are blue. */
  target?: { value: number; label: string };
}

const WIDTH = 720;
const MARGIN = { top: 96, right: 110, bottom: 20, left: 210 };
const ROW = 40;
const BAR = 24;
const INK = "#1f2937";
const MUTED = "#6b7280";
const REACHED = "#2563eb";
const SHORT = "#9ca3af";

/** Draws horizontal bars from zero as an SVG, with a line at the target. */
export function barChart(chart: BarChart): string {
  const { title, subtitle, description, bars, target } = chart;
  const bottom = MARGIN.top + bars.length * ROW;
  const height = bottom + MARGIN.bottom;
  const longest = Math.max(target?.value ?? 0, ...bars.map(({ value }) => value));
  const x = (value: number) =>
    MARGIN.left + (value / longest) * (WIDTH - MARGIN.left - MARGIN.right);

  const rows = bars.map(({ label, value, said }, i) => {
    const y = MARGIN.top + i * ROW + (ROW - BAR) / 2;
    const color = !target || value >= target.value ? REACHED : SHORT;
    return [
      text(MARGIN.left - 10, y + 17, label, `text-anchor="end"`, INK),
      `<rect x="${MARGIN.left}" y="${y}" width="${Math.max(2, x(value) - MARGIN.left).toFixed(1)}" height="${BAR}" fill="${color}"/>`,
      text(
        WIDTH - 16,
        y + 17,
        said,
        `font-weight="600" text-anchor="end"`,
        INK,
      ),
    ].join("\n");
  });
  const line = target && [
    `<line x1="${x(target.value).toFixed(1)}" x2="${x(target.value).toFixed(1)}" y1="${MARGIN.top - 4}" y2="${bottom}" stroke="${INK}" stroke-dasharray="3 3"/>`,
    text(
      x(target.value),
      MARGIN.top - 10,
      target.label,
      `text-anchor="middle"`,
    ),
  ];

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" font-family="system-ui, sans-serif" font-size="14" role="img" aria-labelledby="title desc">
<title id="title">${title}</title>
<desc id="desc">${description}</desc>
<rect width="${WIDTH}" height="${height}" rx="8" fill="#fff"/>
${text(16, 30, title, `font-size="18" font-weight="600"`, INK)}
${text(16, 52, subtitle, `font-size="13"`)}
${[...(line ?? []), ...rows].join("\n")}
</svg>
`;
}

function text(
  x: number,
  y: number,
  content: string,
  attributes = "",
  fill = MUTED,
): string {
  return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${fill}" ${attributes}>${content}</text>`;
}
