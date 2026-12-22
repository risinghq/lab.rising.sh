/**
 * Says one line in a live region. Orca drops a line that changes together with
 * other text, so this one waits until the page has drawn. The region empties
 * again, or a reader who moves through the page would meet the line twice.
 */
export function announcer(region: HTMLElement): (line: string) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (line) => {
    clearTimeout(timer);
    region.textContent = "";
    timer = setTimeout(() => {
      region.textContent = line;
      timer = setTimeout(() => (region.textContent = ""), 2000);
    }, 300);
  };
}
