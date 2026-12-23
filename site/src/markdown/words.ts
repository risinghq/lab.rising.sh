import { defineHastPlugin, type PluginFactoryContext } from "satteri";
import type { Element, ElementContent, RootContent } from "hast";
import { conceptPage } from "../../shared/addresses.ts";
import { findWord, FORMS, wordId, type Word } from "../words.ts";

const TAUGHT =
  /\/skills\/system-design\/(?:SKILL|references\/(?:lessons|further|concepts)\/([^/]+))\.md$/;
/** A word in these is code, a name or already something to press. */
const LEFT_ALONE = new Set(["a", "button", "code", "pre", "h1", "h2", "h3", "h4", "th"]);
const WORD = new RegExp(`(?<![\\w-])(${FORMS.join("|")})(?![\\w-])`, "gi");

/**
 * Makes the first use of each listed word a button that opens its meaning, so a
 * new reader need not leave the page and an experienced one is not told twice.
 */
export function words({ fileURL }: PluginFactoryContext) {
  const taught = fileURL?.pathname.match(TAUGHT);
  if (!taught) return null;
  const page = taught[1] ?? "";
  return defineHastPlugin({
    name: "words",
    after(root, ctx) {
      const met = new Set<Word>();
      const children = (root.children as RootContent[]).map((node) => explain(node, met, page));
      ctx.setField(root, "children", children);
    },
  });
}

function explain<T extends RootContent | ElementContent>(node: T, met: Set<Word>, page: string): T {
  if (node.type !== "element" || LEFT_ALONE.has(node.tagName)) return node;
  const children = node.children.flatMap((child) =>
    child.type === "text" ? split(child.value, met, page) : [explain(child, met, page)],
  );
  return { ...node, children };
}

function split(text: string, met: Set<Word>, page: string): ElementContent[] {
  const out: ElementContent[] = [];
  let from = 0;
  for (const match of text.matchAll(WORD)) {
    const word = findWord(match[0])!;
    if (met.has(word)) continue;
    // "GET" is a request and "get" is a verb.
    if (/^[A-Z]+$/.test(word.word) && match[0] !== match[0].toUpperCase()) continue;
    met.add(word);
    out.push(
      { type: "text", value: text.slice(from, match.index) },
      ...entry(match[0], word, page),
    );
    from = match.index + match[0].length;
  }
  return [...out, { type: "text", value: text.slice(from) }];
}

function entry(form: string, { word, meaning, concept }: Word, page: string): Element[] {
  const id = `word-${wordId(word)}`;
  const button = element(
    "button",
    { type: "button", className: ["word"], popoverTarget: id },
    form,
  );
  const more: ElementContent[] =
    concept && concept !== page
      ? [{ type: "text", value: " " }, element("a", { href: conceptPage(concept) }, "Read more")]
      : [];
  const note = element(
    "span",
    { id, className: ["meaning"], popover: "", dataPagefindIgnore: "" },
    meaning,
  );
  return [button, { ...note, children: [...note.children, ...more] }];
}

function element(tagName: string, properties: Element["properties"], text: string): Element {
  return { type: "element", tagName, properties, children: [{ type: "text", value: text }] };
}
