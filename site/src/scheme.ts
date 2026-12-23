/**
 * The colour scheme: the system's, or the one the reader chose. The choice is
 * `data-scheme` on the root element, which styles/tokens.css reads. An inline
 * script in Head.astro applies a saved choice before the first paint, so the
 * key here and there must match.
 */
export const SCHEMES = ["system", "light", "dark"] as const;
export type Scheme = (typeof SCHEMES)[number];

const KEY = "lab.scheme";
const CHANGED = "schemechange";

export function chosenScheme(): Scheme {
  const { scheme } = document.documentElement.dataset;
  return scheme === "light" || scheme === "dark" ? scheme : "system";
}

export function chooseScheme(scheme: Scheme) {
  try {
    if (scheme === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, scheme);
  } catch {
    // A browser that keeps nothing still changes the colours of this page.
  }
  apply(scheme);
}

/** Calls back when the colours on the page change, by the reader or by the system. */
export function onSchemeChange(callback: () => void) {
  document.addEventListener(CHANGED, callback);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (chosenScheme() === "system") callback();
  });
}

/** Keeps the page on the reader's choice, also when it is made in another tab. */
export function keepScheme() {
  colourToolbar();
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key === KEY) apply(newValue === "light" || newValue === "dark" ? newValue : "system");
  });
}

function apply(scheme: Scheme) {
  if (scheme === "system") delete document.documentElement.dataset.scheme;
  else document.documentElement.dataset.scheme = scheme;
  colourToolbar();
  document.dispatchEvent(new Event(CHANGED));
}

/** Points the browser's toolbar colours at the chosen scheme, or back at the system's. */
function colourToolbar() {
  const chosen = chosenScheme();
  for (const meta of document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")) {
    const own = meta.dataset.for;
    if (chosen === "system") meta.media = `(prefers-color-scheme: ${own})`;
    else meta.media = own === chosen ? "all" : "not all";
  }
}
