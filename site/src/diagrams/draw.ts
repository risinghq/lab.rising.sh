import mermaid from "mermaid";
import { mermaidTheme } from "./theme.ts";
import { narrowConfig, narrowSource } from "./narrow.ts";

/** A drawing shrunk below this is hard to read, so its narrow layout may replace it. */
const READABLE_SCALE = 0.8;

interface Drawing {
  svg: string;
  width: number;
}

/**
 * Draws each block when it first has a width, which for a hidden block is when
 * it opens. It chooses the layout again when that width changes.
 */
export async function drawAll(blocks: Iterable<HTMLElement>) {
  // Mermaid sizes each box by its text, so the font has to be there first.
  await document.fonts.load(`${mermaidTheme.themeVariables.fontSize} "Geist Variable"`);
  for (const block of blocks) drawToFit(block);
}

function drawToFit(block: HTMLElement) {
  const source = block.textContent ?? "";
  let wide: Promise<Drawing | undefined> | undefined;
  let narrow: Promise<Drawing | undefined> | undefined;
  let shown: Drawing | undefined;
  let room = 0;

  const choose = async () => {
    const first = await (wide ??= render(source, mermaidTheme));
    if (!first || room >= first.width * READABLE_SCALE) return first;
    const second = await (narrow ??= render(narrowSource(source), {
      ...mermaidTheme,
      ...narrowConfig(source),
    }));
    return second && second.width < first.width ? second : first;
  };

  new ResizeObserver(async ([entry]) => {
    const width = entry!.contentRect.width;
    if (width === 0 || width === room) return;
    room = width;
    const drawing = await choose();
    // The width changed again while this one was drawn.
    if (width !== room) return;
    block.dataset.drawn = drawing ? "" : "failed";
    if (!drawing || drawing === shown) return;
    shown = drawing;
    block.innerHTML = drawing.svg;
  }).observe(block);
}

let drawings = 0;
let queue: Promise<unknown> = Promise.resolve();

/** Mermaid has one configuration for the page, so drawings are made one at a time. */
function render(source: string, config: typeof mermaidTheme) {
  const drawing = queue.then(() => draw(source, config));
  queue = drawing;
  return drawing;
}

/** Returns nothing when the source has a mistake, and the reader then sees the source itself. */
async function draw(source: string, config: typeof mermaidTheme): Promise<Drawing | undefined> {
  mermaid.initialize({
    ...config,
    startOnLoad: false,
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
