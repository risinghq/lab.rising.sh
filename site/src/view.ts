/**
 * Counts one view of this page. It sends the address and the site the reader
 * came from, and keeps nothing in the browser.
 */
export function countView() {
  if (navigator.webdriver) return;
  const from = document.referrer && new URL(document.referrer).hostname;
  navigator.sendBeacon("/api/view", JSON.stringify({ path: location.pathname, from }));
}
