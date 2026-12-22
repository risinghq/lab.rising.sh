import { defineHastPlugin, type PluginFactoryContext } from "satteri";
import type { RootContent } from "hast";

/**
 * SKILL.md ends with lists of its lessons and concepts, for a reader of the
 * skill. The site has a page for each list, so the method page stops before them.
 */
export function guide({ fileURL }: PluginFactoryContext) {
  if (!fileURL?.pathname.endsWith("/skills/system-design/SKILL.md")) return null;
  return defineHastPlugin({
    name: "method-guide",
    after(root, ctx) {
      const nodes = root.children as RootContent[];
      const end = nodes.findIndex(opensTheLists);
      if (end === -1) throw new Error('SKILL.md has no "Worked lessons" section to stop at.');
      ctx.setField(root, "children", nodes.slice(0, end));
    },
  });
}

function opensTheLists(node: RootContent): boolean {
  if (node.type !== "element" || node.tagName !== "h2") return false;
  const [text] = node.children;
  return text?.type === "text" && text.value === "Worked lessons";
}
