/**
 * A made-up web on one port: `/siteN.example/pK` is page K of site N, and every answer waits
 * `WEB.delayMs`. It counts each request that reaches a site still busy with, or paused after,
 * the one before. `bun bench/web.ts PORT`.
 */
import { seeded } from "@lab/bench-kit/random";
import { LIMITS, WEB } from "./settings";

const TRAP = "calendar.example";
/** A pause shorter than the crawler's by more than this is counted as impolite. */
const SLACK_MS = 50;

const weights = Float64Array.from({ length: WEB.sites }, (_, i) => 1 / (i + 1));
const cumulative = new Float64Array(WEB.sites);
weights.reduce((sum, w, i) => (cumulative[i] = sum + w), 0);
const total = cumulative.at(-1)!;

/** A site picked with odds falling as 1/rank, so a few sites get most links. */
function popularSite(r: number): number {
  const target = r * total;
  let low = 0;
  let high = WEB.sites - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (cumulative[middle]! < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

const filler = `<p>${"lorem ipsum dolor sit amet ".repeat(Math.ceil(WEB.fillerBytes / 27)).slice(0, WEB.fillerBytes)}</p>`;

function page(site: string, path: string): string {
  const random = seeded(Number(Bun.hash.wyhash(site + path, 0n) & 0x7fffffffn));
  const hrefs: string[] = [];
  if (site === TRAP) {
    // Every month links to the next one, forever.
    hrefs.push(`/m${Number(path.slice(2)) + 1}`);
  }
  for (let i = 0; i < WEB.linksPerPage; i++) {
    const at = Math.floor(random() * WEB.pagesPerSite);
    if (random() < WEB.sameSiteShare) hrefs.push(`/p${at}`);
    else if (random() < 0.01) hrefs.push(`https://${TRAP}/m0`);
    else hrefs.push(`https://site${popularSite(random())}.example/p${at}`);
  }
  return `<!doctype html><html><body>${filler}${hrefs.map((h) => `<a href="${h}">x</a>`).join("")}</body></html>`;
}

const sites = new Map<string, { busy: boolean; endedAt: number }>();
let stats = { requests: 0, impolite: 0, trapPages: 0 };
let cpuAtReset = process.cpuUsage();

Bun.serve({
  port: Number(Bun.argv[2]),
  idleTimeout: 60,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/stats") {
      const cpu = process.cpuUsage(cpuAtReset);
      return Response.json({
        ...stats,
        sites: sites.size,
        cpuMs: (cpu.user + cpu.system) / 1000,
      });
    }
    if (pathname === "/reset") {
      stats = { requests: 0, impolite: 0, trapPages: 0 };
      cpuAtReset = process.cpuUsage();
      return new Response("ok");
    }
    const slash = pathname.indexOf("/", 1);
    const site = pathname.slice(1, slash);
    const path = pathname.slice(slash);
    const state = sites.get(site) ?? { busy: false, endedAt: -Infinity };
    sites.set(site, state);
    stats.requests++;
    if (site === TRAP) stats.trapPages++;
    if (
      state.busy ||
      performance.now() - state.endedAt < LIMITS.pauseMs - SLACK_MS
    )
      stats.impolite++;
    state.busy = true;
    await Bun.sleep(WEB.delayMs);
    state.busy = false;
    state.endedAt = performance.now();
    return new Response(page(site, path), {
      headers: { "content-type": "text/html" },
    });
  },
});
console.log("ready");
