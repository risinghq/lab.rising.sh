// Where the components of a practice diagram sit and how the arrows run
// between them. It works on sizes alone, so it needs no DOM.

import { Graph, layout } from "@dagrejs/dagre";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** A rectangle by its top left corner. */
export type Box = Point & Size;

/** Top left corners by component key. */
export type Places = Record<string, Point>;

export interface Arrow {
  from: string;
  to: string;
  label: Size;
}

export interface Route {
  /** The `d` of an SVG path. */
  path: string;
  /** The centre of the label. */
  label: Point;
}

/** Which way a chain of components reads. A narrow screen reads downwards. */
export type Direction = "right" | "down";

const MARGIN = 24;
const GAP = 40;
/** Room between two ranks, beside the label of the arrow. */
const RANK_GAP = 44;
/** How far an arrow from a component to itself reaches out of it. */
const LOOP = 33;

/** Lays the whole diagram out in ranks, and centres it in the room it has. */
export function arrange(
  sizes: Map<string, Size>,
  arrows: Arrow[],
  direction: Direction,
  room: Size,
): Places {
  const graph = new Graph({ multigraph: true });
  graph.setGraph({
    rankdir: direction === "right" ? "LR" : "TB",
    nodesep: GAP,
    ranksep: RANK_GAP,
    marginx: MARGIN,
    marginy: MARGIN,
  });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const [key, size] of sizes) graph.setNode(key, { ...size });
  arrows.forEach(({ from, to, label }, i) => {
    // dagre keeps free room beside a component for its arrow to itself.
    const room = from === to ? LOOP : 0;
    const size = { width: label.width + room, height: label.height + room };
    graph.setEdge(from, to, { ...size, labelpos: "c" }, String(i));
  });
  layout(graph);

  const drawn = graph.graph();
  const left = Math.max(0, (room.width - (drawn.width ?? 0)) / 2);
  const top = Math.max(0, (room.height - (drawn.height ?? 0)) / 2);
  const places: Places = {};
  for (const [key, size] of sizes) {
    const centre = graph.node(key) as Point;
    places[key] = {
      x: Math.round(left + centre.x - size.width / 2),
      y: Math.round(top + centre.y - size.height / 2),
    };
  }
  return places;
}

/**
 * Keeps every component the reader has placed and finds free room for the
 * others: beside a component they connect to, or in the free slot nearest to
 * the middle of the diagram.
 */
export function settle(
  kept: Places,
  sizes: Map<string, Size>,
  arrows: Arrow[],
  direction: Direction,
  room: Size,
): Places {
  const places: Places = {};
  const boxes: Box[] = [];
  const put = (key: string, point: Point) => {
    places[key] = point;
    boxes.push({ ...point, ...sizes.get(key)! });
  };
  const isFree = (box: Box) => boxes.every((other) => !overlaps(grow(box, MARGIN), other));

  for (const key of sizes.keys()) if (kept[key]) put(key, kept[key]);
  for (const [key, size] of sizes) {
    if (places[key]) continue;
    const spots = [
      ...besideNeighbour(key, size, arrows, places, sizes, direction),
      ...slots(room, boxes),
    ];
    const spot = spots.find((point) => isFree({ ...point, ...size }));
    put(key, spot ?? { x: MARGIN, y: Math.max(...boxes.map((b) => b.y + b.height)) + GAP });
  }
  return places;
}

function besideNeighbour(
  key: string,
  size: Size,
  arrows: Arrow[],
  places: Places,
  sizes: Map<string, Size>,
  direction: Direction,
): Point[] {
  const arrow = arrows.find(
    ({ from, to }) => (from === key && places[to]) || (to === key && places[from]),
  );
  if (!arrow) return [];
  const follows = arrow.to === key;
  const anchor = follows ? arrow.from : arrow.to;
  const { x, y } = places[anchor]!;
  const { width, height } = sizes.get(anchor)!;
  const across = direction === "right" ? arrow.label.width : arrow.label.height;
  const gap = across + 2 * RANK_GAP;
  const spots: Point[] = [];
  for (const side of [0, 1, -1, 2, -2, 3, -3]) {
    const spot =
      direction === "right"
        ? { x: follows ? x + width + gap : x - size.width - gap, y: y + side * (height + GAP) }
        : { x: x + side * (width + GAP), y: follows ? y + height + gap : y - size.height - gap };
    if (spot.x >= 0 && spot.y >= 0) spots.push(spot);
  }
  return spots;
}

function slots(room: Size, boxes: Box[]): Point[] {
  const spots: Point[] = [];
  for (let y = MARGIN; y < room.height - 2 * GAP; y += GAP) {
    for (let x = MARGIN; x < room.width - 4 * GAP; x += GAP) spots.push({ x, y });
  }
  if (boxes.length === 0) return spots;
  const mean = (of: (box: Box) => number) =>
    boxes.reduce((sum, box) => sum + of(box), 0) / boxes.length;
  const middle = { x: mean((box) => box.x), y: mean((box) => box.y) };
  const far = ({ x, y }: Point) => Math.hypot(x - middle.x, y - middle.y);
  return spots.sort((a, b) => far(a) - far(b));
}

/** How far the middle of an arrow may bend away from the straight line. */
const BENDS = [0, 28, -28, 56, -56, 90, -90, 130, -130, 180, -180, 240, -240];
/** Where on its arrow a label may sit, from the start to the end. */
const ALONG = [0.5, 0.42, 0.58, 0.34, 0.66];
/** How often every arrow chooses again. */
const ROUNDS = 3;
const STEPS = 48;
/**
 * The cost of a label past the left or top edge, where nobody can see or press
 * it. A crossing costs 4 to 10, so this outweighs several.
 */
const OFF_CANVAS = 60;
/** Room between an arrow's tip and the component. */
const TIP = 3;

/**
 * Runs each arrow on the straightest curve that stays off the other
 * components, the other labels, and an arrow between the same two.
 */
export function route(boxes: Map<string, Box>, arrows: Arrow[]): Route[] {
  const lines: (Line | undefined)[] = arrows.map(() => undefined);
  // The first round knows only the arrows before each one. In the next ones an
  // arrow gives way to those after it.
  for (let round = 0, isSettled = false; round < ROUNDS && !isSettled; round++) {
    isSettled = true;
    arrows.forEach((arrow, i) => {
      if (arrow.from === arrow.to) return;
      const rest = lines.filter((line, j) => line !== undefined && j !== i) as Line[];
      const line = run(arrow, boxes, rest);
      const was = lines[i]?.words;
      if (line.words.x !== was?.x || line.words.y !== was.y) isSettled = false;
      lines[i] = line;
    });
  }
  const drawn = lines.filter((line) => line !== undefined);
  const curves = drawn.map(({ curve }) => curve);
  const labels = drawn.map(({ words }) => words).filter(({ width }) => width > 0);
  const loop = ({ from, label }: Arrow): Route => {
    const others = [...boxes].filter(([key]) => key !== from).map(([, box]) => box);
    let best: (Loop & { cost: number }) | undefined;
    for (const side of SIDES) {
      const drawn = loopOn(side, boxes.get(from)!, label);
      const cost =
        [...others, ...labels].filter((box) => drawn.zones.some((z) => overlaps(z, box))).length +
        curves.filter((curve) => drawn.zones.some((zone) => crosses(curve, zone))).length +
        (drawn.zones.some(({ x, y }) => x < 0 || y < 0) ? 10 : 0);
      if (!best || cost < best.cost) best = { ...drawn, cost };
    }
    labels.push(...best!.zones);
    return best!;
  };
  // A loop can leave on any side, so it takes what the other arrows leave free.
  return arrows.map((arrow, i) => {
    const line = lines[i];
    if (!line) return loop(arrow);
    const path = between(line.curve, boxes.get(arrow.from)!, boxes.get(arrow.to)!);
    return { path, label: centre(line.words) };
  });
}

/** A quadratic curve: start, control point, end. */
type Curve = [Point, Point, Point];

interface Line {
  curve: Curve;
  words: Box;
  /** The two components and the bend, which only one arrow may have. */
  lane: string;
}

/** Picks the bend of an arrow, and the place of its label, that disturb the rest least. */
function run({ from, to, label }: Arrow, boxes: Map<string, Box>, rest: Line[]): Line {
  const a = boxes.get(from)!;
  const b = boxes.get(to)!;
  const others = [...boxes].filter(([key]) => key !== from && key !== to).map(([, box]) => box);
  const labels = rest.map(({ words }) => words).filter(({ width }) => width > 0);
  const pair = [from, to].sort().join("\n");
  // Both directions measure the bend from the same side.
  const side = from < to ? 1 : -1;
  const count = <T>(items: T[], isHit: (item: T) => boolean) => items.filter(isHit).length;
  let best: Line | undefined;
  let least = Infinity;
  for (const bent of BENDS) {
    const curve = bend(a, b, bent * side);
    const lane = `${pair}\n${bent}`;
    const costOfCurve =
      count(others, (box) => crosses(curve, grow(box, 8))) * 10 +
      count(labels, (box) => crosses(curve, box)) * 4 +
      count(rest, (line) => line.lane === lane) * 6 +
      Math.abs(bent) / 100;
    if (costOfCurve >= least) continue;
    for (const along of ALONG) {
      const words = around(at(curve, along), label);
      const costOfLabel =
        label.width === 0
          ? 0
          : (words.x < 0 || words.y < 0 ? OFF_CANVAS : 0) +
            ([a, b, ...others].some((box) => overlaps(words, box)) ? 4 : 0) +
            count(labels, (box) => overlaps(words, box)) * 4 +
            count(rest, (line) => crosses(line.curve, words)) * 4 +
            Math.abs(along - 0.5) * 2;
      if (costOfCurve + costOfLabel >= least) continue;
      least = costOfCurve + costOfLabel;
      best = { curve, words, lane };
    }
  }
  return best!;
}

function bend(a: Box, b: Box, by: number): Curve {
  const start = centre(a);
  const end = centre(b);
  const length = Math.hypot(end.x - start.x, end.y - start.y) || 1;
  const normal = { x: (start.y - end.y) / length, y: (end.x - start.x) / length };
  // A control point pulls the middle of the curve half of its own distance.
  const control = {
    x: (start.x + end.x) / 2 + normal.x * by * 2,
    y: (start.y + end.y) / 2 + normal.y * by * 2,
  };
  return [start, control, end];
}

function at([start, control, end]: Curve, t: number): Point {
  const mix = (p: number, q: number, r: number) =>
    (1 - t) ** 2 * p + 2 * (1 - t) * t * q + t ** 2 * r;
  return { x: mix(start.x, control.x, end.x), y: mix(start.y, control.y, end.y) };
}

function crosses(curve: Curve, box: Box): boolean {
  // A curve stays inside the triangle of its points, so a box off it is cheap.
  const [p, q, r] = curve;
  if (Math.max(p.x, q.x, r.x) < box.x || Math.min(p.x, q.x, r.x) > box.x + box.width) return false;
  if (Math.max(p.y, q.y, r.y) < box.y || Math.min(p.y, q.y, r.y) > box.y + box.height) return false;
  for (let i = 0; i <= STEPS; i++) if (contains(box, at(curve, i / STEPS))) return true;
  return false;
}

/** The part of the curve outside both boxes, so the tip touches the edge. */
function between(curve: Curve, a: Box, b: Box): string {
  let first = 0;
  let last = 1;
  while (first < 1 && contains(a, at(curve, first))) first += 1 / 400;
  while (last > first && contains(grow(b, TIP), at(curve, last))) last -= 1 / 400;
  const [start, control, end] = curve;
  const p = at(curve, first);
  const q = at(curve, last);
  const mix = (m: number, n: number, o: number) =>
    (1 - first) * (1 - last) * m + ((1 - first) * last + first * (1 - last)) * n + first * last * o;
  const c = { x: mix(start.x, control.x, end.x), y: mix(start.y, control.y, end.y) };
  return `M${write(p)} Q${write(c)} ${write(q)}`;
}

/** The way out of a component on each side, the first choice first. */
const SIDES: Point[] = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
];

interface Loop extends Route {
  /** The room that the curve and the label take. */
  zones: Box[];
}

/** Draws the arrow from a component to itself on one side of it. */
function loopOn(out: Point, box: Box, label: Size): Loop {
  const isLevel = out.x !== 0;
  // Above and below, the loop stays off the middle, where other arrows leave.
  const foot = isLevel
    ? { x: out.x > 0 ? box.x + box.width : box.x, y: box.y + box.height / 2 }
    : { x: box.x + box.width - 28, y: out.y > 0 ? box.y + box.height : box.y };
  const point = (away: number, along: number): Point =>
    isLevel
      ? { x: foot.x + out.x * away, y: foot.y + along }
      : { x: foot.x + along, y: foot.y + out.y * away };
  // A cubic curve reaches three quarters of the way to its control points.
  const pull = LOOP / 0.75;
  const ends = [point(pull, -26), point(pull, 26), point(TIP, 14)].map(write).join(" ");
  const middle = point(LOOP + 4 + (isLevel ? label.width : label.height) / 2, 0);
  const curve = around(
    point(LOOP / 2 + 2, 0),
    isLevel ? { width: LOOP, height: 40 } : { width: 40, height: LOOP },
  );
  return {
    path: `M${write(point(0, -14))} C${ends}`,
    label: middle,
    zones: label.width > 0 ? [curve, around(middle, label)] : [curve],
  };
}

const write = ({ x, y }: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;

const centre = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

const around = (point: Point, size: Size): Box => ({
  x: point.x - size.width / 2,
  y: point.y - size.height / 2,
  ...size,
});

const grow = (box: Box, by: number): Box => ({
  x: box.x - by,
  y: box.y - by,
  width: box.width + 2 * by,
  height: box.height + 2 * by,
});

const contains = (box: Box, { x, y }: Point): boolean =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
