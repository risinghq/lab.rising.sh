import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import satori from "satori";
import sharp from "sharp";

const SIZE = { width: 1200, height: 630 };

// The light colours of tokens.css.
const DESK = "#e6dbc7";
const PAPER = "#f8f4eb";
const BORDER = "#d9d5ca";
const INK = "#26302b";
const MUTED = "#5d635b";
const TERRACOTTA = "#c45832";

const SECTIONS: Record<string, { name: string; crayon: string }> = {
  problems: { name: "Practise", crayon: TERRACOTTA },
  concepts: { name: "Concepts", crayon: "#35689e" },
  method: { name: "The method", crayon: "#35689e" },
  lesson: { name: "Lesson", crayon: "#35689e" },
  further: { name: "Lesson", crayon: "#35689e" },
  drill: { name: "Drill", crayon: "#3f7560" },
  review: { name: "Design review", crayon: "#3f7560" },
  experiment: { name: "Experiment", crayon: "#d7a928" },
};

// Satori cannot read WOFF2, the only format of the site's variable font.
const { resolve } = createRequire(import.meta.url);
const fonts = Promise.all(
  [
    "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff",
    "@fontsource/geist/files/geist-latin-400-normal.woff",
  ].map((file) => readFile(resolve(file))),
);
const mark = readFile("public/mark.svg", "base64");

const element = (type: string, props: object) => ({ type, props });
const box = (style: object, ...children: unknown[]) =>
  element("div", { style: { display: "flex", boxSizing: "border-box", ...style }, children });

interface Card {
  /** The kind of page: a key of SECTIONS. */
  section: string;
  title: string;
  description: string;
}

/** The PNG of one page's share image: its title and description on the paper sheet. */
export async function drawCard({ section, title, description }: Card): Promise<Buffer> {
  const [display, sans] = await fonts;
  const { name, crayon } = SECTIONS[section] ?? { name: "", crayon: TERRACOTTA };

  const logo = element("img", {
    src: `data:image/svg+xml;base64,${await mark}`,
    width: 44,
    height: 44,
  });
  const header = box(
    { alignItems: "center", fontSize: 28, color: MUTED },
    logo,
    box({ marginLeft: 14, color: INK }, "lab.rising.sh"),
    box({ marginLeft: "auto" }, name),
  );
  const heading = box(
    {
      fontFamily: "Cormorant Garamond",
      fontSize: title.length > 45 ? 80 : 104,
      lineHeight: 1,
      letterSpacing: "-0.02em",
      color: INK,
    },
    title,
  );
  const summary = box(
    {
      display: "block",
      marginTop: 28,
      maxWidth: 960,
      fontSize: 30,
      lineHeight: 1.4,
      lineClamp: 3,
      color: MUTED,
    },
    description,
  );
  const sheet = box(
    {
      flexDirection: "column",
      width: "100%",
      padding: "44px 56px 52px",
      background: PAPER,
      border: `1px solid ${BORDER}`,
      borderTop: `12px solid ${crayon}`,
      borderRadius: 18,
    },
    header,
    box({ flexDirection: "column", marginTop: "auto" }, heading, summary),
  );
  const desk = box(
    { width: "100%", height: "100%", padding: 28, background: DESK, fontFamily: "Geist" },
    sheet,
  );

  const svg = await satori(desk as unknown as Parameters<typeof satori>[0], {
    ...SIZE,
    fonts: [
      { name: "Cormorant Garamond", data: display!, weight: 500 },
      { name: "Geist", data: sans!, weight: 400 },
    ],
  });
  return sharp(Buffer.from(svg)).png({ palette: true }).toBuffer();
}
