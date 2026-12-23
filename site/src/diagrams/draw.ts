import mermaid from "mermaid";
import { onSchemeChange } from "../scheme.ts";
import { mermaidTheme, withOwnColors, type MermaidTheme } from "./theme.ts";
import { boxesAndColumns, narrowConfig, narrowSources, type Table } from "./narrow.ts";

/** A drawing shrunk below this is hard to read, so its narrow layout may replace it. */
const READABLE_SCALE = 0.8;

/** No drawing shrinks below this. Its box scrolls sideways instead. */
const SMALLEST_SCALE = 0.7;

// Mermaid draws every block itself, in its own colours, when the page has loaded. This
// module waits for the fonts, so on a slow phone that came first.
mermaid.initialize({ startOnLoad: false });

const KINDS: [RegExp, string][] = [
  [/^erDiagram/m, "Entity diagram"],
  [/^sequenceDiagram/m, "Sequence diagram"],
  [/^stateDiagram/m, "State diagram"],
  [/^xychart/m, "Chart"],
];

interface Drawing {
  svg: string;
  width: number;
  /** The columns that did not fit in the drawing. */
  tables?: Table[];
}

/**
 * Draws each block when it first has a width, which for a hidden block is when
 * it opens. It chooses the layout again when that width changes, and draws
 * again when the colours do.
 */
export async function drawAll(blocks: Iterable<HTMLElement>) {
  // Mermaid sizes each box by its text, so the page's font has to be there first.
  // `fonts.load` would reject where a system fallback is not installed.
  await document.fonts.ready;
  for (const block of blocks) drawToFit(block);
}

function drawToFit(block: HTMLElement) {
  const source = block.textContent ?? "";
  let layouts = layoutsOf(source);
  let shown: Drawing | undefined;
  let room = 0;
  block.role = "figure";
  block.ariaLabel = nameOf(block, source);

  const show = async () => {
    const asked = { layouts, room };
    const drawing = await layouts.fitting(room);
    // The width or the colours changed while this one was drawn.
    if (asked.layouts !== layouts || asked.room !== room) return;
    block.dataset.drawn = drawing ? "" : "failed";
    if (!drawing) return;
    if (drawing !== shown) {
      block.innerHTML = drawing.svg;
      if (drawing.tables?.length) block.append(columnList(drawing.tables));
    }
    shown = drawing;
    const smallest = drawing.width * SMALLEST_SCALE;
    block.querySelector("svg")!.style.minWidth = `${smallest}px`;
    // A keyboard user has to reach a box that scrolls, and only that one.
    if (room < smallest) block.tabIndex = 0;
    else block.removeAttribute("tabindex");
  };

  new ResizeObserver(([entry]) => {
    const { width } = entry!.contentRect;
    if (width === 0 || width === room) return;
    room = width;
    void show();
  }).observe(block);

  onSchemeChange(() => {
    layouts = layoutsOf(source);
    if (room) void show();
  });
}

/** What the drawing is, and the section it belongs to. */
function nameOf(block: HTMLElement, source: string): string {
  const kind = KINDS.find(([pattern]) => pattern.test(source.trimStart()))?.[1] ?? "Flow diagram";
  const heading = [...document.querySelectorAll("h1, h2, h3")]
    .filter((each) => each.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING)
    .at(-1);
  return heading ? `${kind}: ${heading.textContent.trim()}` : kind;
}

/** The drawings of one source in the colours of now, each made when it is first needed. */
function layoutsOf(source: string) {
  let wide: Promise<Drawing | undefined> | undefined;
  let narrow: Promise<Drawing> | undefined;
  let bare: Promise<Drawing> | undefined;

  return {
    async fitting(room: number) {
      const first = await (wide ??= render(source, mermaidTheme()));
      if (!first || room >= first.width * READABLE_SCALE) return first;
      const second = await (narrow ??= narrowest(first, source));
      if (room >= second.width * SMALLEST_SCALE) return second;
      return (bare ??= boxesOnly(second, source));
    },
  };
}

/** The boxes and their relations, with the columns to list under them. */
async function boxesOnly(known: Drawing, source: string): Promise<Drawing> {
  const { boxes, tables } = boxesAndColumns(source);
  if (tables.length === 0) return known;
  const drawing = await narrowest(known, boxes);
  return drawing === known ? known : { ...drawing, tables };
}

function columnList(tables: Table[]): HTMLElement {
  const list = document.createElement("dl");
  list.className = "diagram-columns";
  for (const { name, columns } of tables) {
    list.append(textIn("dt", name));
    for (const column of columns) {
      const row = document.createElement("dd");
      const about = [column.type, column.key === "PK" && "primary key", column.note];
      row.append(textIn("b", column.name), ` ${about.filter(Boolean).join(", ")}`);
      list.append(row);
    }
  }
  return list;
}

function textIn(tag: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

/** The least wide of a known drawing and the layouts of its source for a phone. */
async function narrowest(known: Drawing, source: string): Promise<Drawing> {
  const config = { ...mermaidTheme(), ...narrowConfig(source) };
  const drawn = await Promise.all(narrowSources(source).map((each) => render(each, config)));
  return drawn.reduce<Drawing>(
    (best, each) => (each && each.width < best.width ? each : best),
    known,
  );
}

let drawings = 0;
let queue: Promise<unknown> = Promise.resolve();

/** Mermaid has one configuration for the page, so drawings are made one at a time. */
function render(source: string, config: MermaidTheme) {
  const drawing = queue.then(() => draw(withOwnColors(source), config));
  queue = drawing;
  return drawing;
}

/** Returns nothing when the source has a mistake, and the reader then sees the source itself. */
async function draw(source: string, config: MermaidTheme): Promise<Drawing | undefined> {
  mermaid.initialize({
    ...config,
    securityLevel: "strict",
    suppressErrorRendering: true,
  });
  try {
    const { svg } = await mermaid.render(`diagram-${++drawings}`, source);
    return { svg, width: Number(svg.match(/viewBox="\S+ \S+ ([\d.]+)/)![1]) };
  } catch (error) {
    console.error("A diagram could not be drawn.", error);
  }
}
