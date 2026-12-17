import { defineHastPlugin, type PluginFactoryContext } from "satteri";
import type { Element, ElementContent, RootContent } from "hast";

const LESSON_PATH = /\/references\/lessons\/[^/]+\.md$/;

/**
 * Turns each h2 section of a lesson into a step. A tall diagram moves to its own
 * column, so the page can pin it beside the text; a wide one stays in the flow.
 * Blockquotes that open with **Common mistake:**, **Met:** or **Missed:** become
 * cards. The label can say where, as in **Missed, in our first build:**.
 */
export function steps({ fileURL }: PluginFactoryContext) {
  if (!fileURL || !LESSON_PATH.test(fileURL.pathname)) return null;
  return defineHastPlugin({
    name: "lesson-steps",
    after(root, ctx) {
      ctx.setField(root, "children", groupSteps(root.children as RootContent[]));
    },
  });
}

function groupSteps(nodes: RootContent[]): RootContent[] {
  const out: RootContent[] = [];
  let step: ElementContent[] | null = null;
  const close = () => {
    if (step) out.push(buildStep(step));
  };
  for (const node of nodes) {
    if (node.type === "element" && node.tagName === "h2") {
      close();
      step = [node];
    } else if (step) {
      step.push(node as ElementContent);
    } else {
      out.push(node);
    }
  }
  close();
  return out;
}

function buildStep(nodes: ElementContent[]): Element {
  const figures = nodes.filter(isTallDiagram);
  const text = nodes.filter((node) => !isTallDiagram(node)).map(markFeedback);
  if (figures.length === 0) return block("section", ["step"], text);
  return block(
    "section",
    ["step", "has-figure"],
    [block("div", ["step-text"], text), block("div", ["step-figure"], figures)],
  );
}

// diagrams.ts makes a mermaid block a raw `<pre class="mermaid">`.
// Entity and state diagrams grow downwards, so they fit half a page. Flows and
// sequences grow sideways and would shrink until nobody can read them.
function isTallDiagram(node: ElementContent): boolean {
  return (
    node.type === "raw" && /^<pre class="mermaid"[^>]*>\s*(erDiagram|stateDiagram)/.test(node.value)
  );
}

function markFeedback(node: ElementContent): ElementContent {
  if (node.type !== "element" || node.tagName !== "blockquote") return node;
  const label = feedbackLabel(node);
  if (!label) return node;
  return { ...node, properties: { ...node.properties, className: ["feedback", label] } };
}

function feedbackLabel(quote: Element): "mistake" | "met" | "missed" | null {
  const para = quote.children.find((c): c is Element => c.type === "element");
  const strong = para?.children[0];
  if (strong?.type !== "element" || strong.tagName !== "strong") return null;
  const word = strong.children[0];
  if (word?.type !== "text") return null;
  if (word.value === "Common mistake:") return "mistake";
  if (/^Met\b.*:$/.test(word.value)) return "met";
  if (/^Missed\b.*:$/.test(word.value)) return "missed";
  return null;
}

function block(tagName: string, className: string[], children: ElementContent[]): Element {
  return { type: "element", tagName, properties: { className }, children };
}
