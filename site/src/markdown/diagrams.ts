import { defineMdastPlugin } from "satteri";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };

/**
 * Keeps the source of a mermaid code block as text in the page, for draw.ts to
 * replace with the drawing.
 */
export const diagrams = defineMdastPlugin({
  name: "diagrams",
  code(node) {
    if (node.lang !== "mermaid") return;
    const source = node.value.replace(/[&<>]/g, (char) => ENTITIES[char]!);
    return { type: "html", value: `<pre class="mermaid" data-pagefind-ignore>${source}</pre>` };
  },
});
