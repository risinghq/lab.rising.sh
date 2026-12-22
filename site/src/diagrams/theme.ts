/**
 * The look of every diagram, read from the page's tokens as they are now.
 * Mermaid derives shades from these colours and parses only sRGB notations, so
 * each one is resolved to hex. A diagram keeps its natural size; the component
 * that shows it fits it to the page.
 */
export function mermaidTheme() {
  const sheet = token("--sheet");
  const paper = token("--paper");
  const shade = token("--shade");
  const border = token("--border");
  const fg = token("--fg");
  const blue = token("--blue");
  return {
    theme: "base" as const,
    // ELK, the default, adds 440 kB to every page with a drawing.
    layout: "dagre",
    flowchart: { useMaxWidth: false },
    sequence: { useMaxWidth: false },
    er: { useMaxWidth: false },
    state: { useMaxWidth: false },
    themeVariables: {
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--font-sans"),
      fontSize: "15px",
      background: sheet,
      primaryColor: paper,
      primaryBorderColor: blue,
      primaryTextColor: fg,
      secondaryColor: shade,
      tertiaryColor: sheet,
      titleColor: fg,
      actorBkg: paper,
      actorBorder: blue,
      lineColor: token("--fg-muted"),
      edgeLabelBackground: sheet,
      rowOdd: sheet,
      rowEven: paper,
      noteTextColor: fg,
      noteBkgColor: shade,
      noteBorderColor: border,
      useGradient: false,
      dropShadow: "none",
      xyChart: { plotColorPalette: blue },
    },
  };
}

export type MermaidTheme = ReturnType<typeof mermaidTheme>;

/**
 * The lessons mark the parts that a step adds with `class … new`. The colours
 * in their source are for readers on GitHub.
 */
export function withOwnColors(source: string): string {
  return source.replace(
    /classDef new .*/,
    () => `classDef new fill:${token("--blue-shade")},stroke:${token("--blue")}`,
  );
}

/** A colour token in hex, whatever notation and colour scheme the stylesheet uses. */
function token(name: `--${string}`): string {
  const probe = document.createElement("i");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();

  const canvas = new OffscreenCanvas(1, 1).getContext("2d")!;
  canvas.fillStyle = color;
  canvas.fillRect(0, 0, 1, 1);
  const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((channel) => channel!.toString(16).padStart(2, "0")).join("")}`;
}
