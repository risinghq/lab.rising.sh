/**
 * The sources worth trying on a phone. A flow that runs sideways runs down the
 * page. Tables stand side by side when many hang on one, and one above the
 * other when they form a chain, so both directions are tried.
 */
export function narrowSources(source: string): string[] {
  if (/^\s*erDiagram/.test(source))
    return [source, source.replace(/^(\s*erDiagram)/, "$1\n  direction LR")];
  return [source.replace(/^(\s*flowchart) LR/, "$1 TB")];
}

/**
 * Tables without the notes beside their columns, for a phone where the notes
 * do not fit. The text under the diagram has to say what matters in them.
 */
export function withoutNotes(source: string): string {
  if (!/^\s*erDiagram/.test(source)) return source;
  return source.replace(/^(\s*\w+ \w+(?: (?:PK|FK|UK))?) ".*"$/gm, "$1");
}

/** Spacing that keeps a diagram close to the width of a phone, so its text stays readable. */
export function narrowConfig(source: string) {
  return {
    flowchart: {
      useMaxWidth: false,
      nodeSpacing: 14,
      rankSpacing: 32,
      wrappingWidth: 104,
      minNodeWidth: 40,
    },
    sequence: { useMaxWidth: false, wrap: true, diagramMarginX: 0, ...sequenceColumns(source) },
    er: {
      useMaxWidth: false,
      nodeSpacing: 14,
      rankSpacing: 50,
      minEntityWidth: 60,
      entityPadding: 10,
    },
    state: { useMaxWidth: false, nodeSpacing: 14, rankSpacing: 32, minNodeWidth: 40 },
    xyChart: { useMaxWidth: false, width: 340, height: 300, titleFontSize: 14 },
  };
}

/** Messages are written between the columns, so fewer columns get more room between them. */
function sequenceColumns(source: string) {
  const columns = source.match(/^\s*(participant|actor)\s/gm)?.length ?? 2;
  if (columns <= 2) return { width: 100, actorMargin: 80 };
  if (columns === 3) return { width: 92, actorMargin: 24 };
  return { width: 80, actorMargin: 14 };
}
