/** Scrolls to a block that just opened and gives its heading the focus. */
export function reveal(block: HTMLElement, heading: HTMLElement): void {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  heading.focus({ preventScroll: true });
  block.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
}
