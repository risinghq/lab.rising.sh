/** Scrolls a block to the top and gives the focus to what the reader needs next. */
export function reveal(block: HTMLElement, focus: HTMLElement): void {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // A focus that scrolls would cancel the smooth scroll.
  focus.focus({ preventScroll: true });
  block.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
}
