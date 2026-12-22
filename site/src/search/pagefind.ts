/** What this site uses of the script that `searchIndex` writes at build time. */
export interface Pagefind {
  init(): Promise<void>;
  /** Null when a newer search started before the wait ended. */
  debouncedSearch(term: string, options?: object, wait?: number): Promise<Found | null>;
}

interface Found {
  results: { data(): Promise<Page> }[];
}

export interface Page {
  url: string;
  /** HTML: the escaped text of the page, with `<mark>` around the words found. */
  excerpt: string;
  /** `kind` is the name of the page's kind in kinds.ts, when it has one. */
  meta: { title: string; kind?: string };
  sub_results: { title: string; url: string }[];
}

const SCRIPT = "/pagefind/pagefind.js";

export const loadPagefind = (): Promise<Pagefind> => import(/* @vite-ignore */ SCRIPT);
