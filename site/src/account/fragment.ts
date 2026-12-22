/** Takes the message for this page out of its address, so a reload does not repeat it. */
export function clearFragment(): void {
  history.replaceState(null, "", location.pathname);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
