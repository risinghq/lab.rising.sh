import { fontProviders } from "astro/config";

/**
 * The typefaces, each under the custom property that the styles use. Astro adds
 * a system fallback with the same metrics, so the text keeps its lines while a
 * font loads. `components/site/Head.astro` chooses which ones load first.
 */
export const fonts = [
  family(
    "Geist",
    "--font-sans",
    "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
    "100 900",
    ["system-ui", "sans-serif"],
  ),
  family(
    "Cormorant Garamond",
    "--font-display",
    "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-normal.woff2",
    "400",
    ["Iowan Old Style", "Georgia", "serif"],
  ),
  family("Kalam", "--font-hand", "@fontsource/kalam/files/kalam-latin-400-normal.woff2", "400", [
    "Segoe Print",
    "cursive",
  ]),
];

function family(
  name: string,
  cssVariable: `--${string}`,
  file: string,
  weight: string,
  fallbacks: [string, ...string[]],
) {
  return {
    provider: fontProviders.local(),
    name,
    cssVariable,
    fallbacks,
    options: { variants: [{ src: [file], weight, style: "normal" as const }] },
  };
}
