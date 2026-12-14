/**
 * The look of every diagram, in lessons and in the practice canvas. Mermaid
 * derives shades from these colours, so it needs the hex values of
 * styles/tokens.css. A diagram keeps its natural size; the component that
 * shows it fits it to the page.
 */
export const mermaidTheme = {
  theme: "base" as const,
  flowchart: { useMaxWidth: false },
  sequence: { useMaxWidth: false },
  er: { useMaxWidth: false },
  state: { useMaxWidth: false },
  themeVariables: {
    fontFamily: '"Geist Variable", system-ui, sans-serif',
    fontSize: "15px",
    background: "#fffcf5",
    primaryColor: "#f8f4eb",
    primaryBorderColor: "#35689e",
    primaryTextColor: "#26302b",
    secondaryColor: "#eee8db",
    tertiaryColor: "#fffcf5",
    lineColor: "#5d635b",
    edgeLabelBackground: "#fffcf5",
    noteBkgColor: "#eee8db",
    noteBorderColor: "#d9d5ca",
    useGradient: false,
    dropShadow: "none",
    xyChart: { plotColorPalette: "#35689e" },
  },
};
