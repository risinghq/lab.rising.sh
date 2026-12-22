/**
 * Scrolls a block to the top and gives the focus to what the reader needs next.
 * What leads up to the block stays above it when both fit on the screen.
 */
export function reveal(block: HTMLElement, focus: HTMLElement, lead?: HTMLElement): void {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // The step may still hide the block. Every component has drawn after this turn.
  queueMicrotask(() => {
    // A focus that scrolls would cancel the smooth scroll.
    focus.focus({ preventScroll: true });
    const top = lead && fits(lead, block) ? lead : block;
    top.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  });
}

function fits(lead: HTMLElement, block: HTMLElement): boolean {
  const workspace = block.closest("practice-workspace")!;
  const foot = workspace.querySelector<HTMLElement>("[data-foot]")!;
  const height = block.getBoundingClientRect().bottom - lead.getBoundingClientRect().top;
  return height <= workspace.clientHeight - foot.offsetHeight;
}
