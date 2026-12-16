export const BLUE = "#2563eb";
export const RED = "#dc2626";

export interface Line {
  label: string;
  color: string;
  /** One value for each step of the x axis, a second unless the chart says otherwise. */
  values: number[];
  /** Moves the label down from the end of the line, in pixels. */
  labelShift?: number;
}

export interface LineChart {
  title: string;
  subtitle: string;
  description: string;
  lines: Line[];
  yTicks: number[];
  unit?: string;
  event?: { second: number; label: string };
  /** Labels a tick every `every` values. The default labels seconds. */
  axis?: { every: number; label: (index: number) => string };
}

const WIDTH = 720;
const HEIGHT = 380;
const MARGIN = { top: 86, right: 160, bottom: 44, left: 60 };
const INK = "#1f2937";
const MUTED = "#6b7280";
const GRID = "#e5e7eb";

/** Draws one value per second as an SVG, with each line named at its end. */
export function lineChart({ title, subtitle, description, lines, yTicks, unit = "", event, axis }: LineChart): string {
  const seconds = lines[0]!.values.length;
  const right = WIDTH - MARGIN.right;
  const bottom = HEIGHT - MARGIN.bottom;
  const x = (second: number) => MARGIN.left + (second / seconds) * (right - MARGIN.left);
  const y = (value: number) => bottom - (value / yTicks.at(-1)!) * (bottom - MARGIN.top);

  const grid = yTicks.map(
    (tick) =>
      `<line x1="${MARGIN.left}" x2="${right}" y1="${y(tick)}" y2="${y(tick)}" stroke="${GRID}"/>` +
      text(MARGIN.left - 8, y(tick) + 4, `${tick.toLocaleString("en")}${unit}`, `text-anchor="end"`),
  );
  const step = axis?.every ?? (seconds > 60 ? 10 : 5);
  const label = axis?.label ?? ((i: number) => `${i} s`);
  const time = Array.from({ length: Math.floor(seconds / step) + 1 }, (_, i) =>
    text(x(i * step), bottom + 18, label(i * step), `text-anchor="middle"`),
  );
  const marker = !event ? [] : [
    `<line x1="${x(event.second)}" x2="${x(event.second)}" y1="${MARGIN.top - 6}" y2="${bottom}" stroke="${MUTED}" stroke-dasharray="2 3"/>`,
    text(x(event.second), MARGIN.top - 10, event.label, `text-anchor="middle"`, INK),
  ];
  const drawn = lines.flatMap(({ label, color, values, labelShift = 0 }) => [
    `<path d="${path(values.map((value, i) => [x(i + 0.5), y(value)]))}" fill="none" stroke="${color}" stroke-width="2.5"/>`,
    text(right + 4, y(values.at(-1)!) + 4 + labelShift, label, `font-weight="600"`, color),
  ]);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="system-ui, sans-serif" font-size="12" role="img" aria-labelledby="title desc">
<title id="title">${title}</title>
<desc id="desc">${description}</desc>
<rect width="${WIDTH}" height="${HEIGHT}" rx="8" fill="#fff"/>
${text(16, 30, title, `font-size="18" font-weight="600"`, INK)}
${text(16, 52, subtitle, `font-size="13"`)}
${[...grid, ...time, ...marker, ...drawn].join("\n")}
</svg>
`;
}

function text(x: number, y: number, content: string, attributes = "", fill = MUTED): string {
  return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${fill}" ${attributes}>${content}</text>`;
}

function path(points: [number, number][]): string {
  return points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}
