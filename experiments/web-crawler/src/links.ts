/**
 * The addresses a page links to: absolute, http or https, without the part after "#", each
 * once. A `<base href>` in the page changes what relative links point to.
 */
export async function links(
  html: string | Uint8Array,
  pageUrl: string,
): Promise<string[]> {
  const hrefs: string[] = [];
  let base = pageUrl;
  await new HTMLRewriter()
    .on("base[href]", {
      element(element) {
        const resolved = absolute(element.getAttribute("href")!, pageUrl);
        if (resolved) base = resolved;
      },
    })
    .on("a[href]", {
      element(element) {
        hrefs.push(element.getAttribute("href")!);
      },
    })
    .transform(new Response(html as string | Uint8Array<ArrayBuffer>))
    .arrayBuffer();
  const found = new Set<string>();
  for (const href of hrefs) {
    const url = absolute(href, base);
    if (url) found.add(url);
  }
  return [...found];
}

function absolute(href: string, base: string): string | null {
  const url = URL.parse(href.trim(), base);
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:"))
    return null;
  url.hash = "";
  return url.href;
}

/** The site a page belongs to, for politeness: its host name. */
export const siteOf = (url: string): string => URL.parse(url)?.hostname ?? "";
