import { pinned } from "@lab/bench-kit/machine";
import { type Lab, round } from "../lab";
import { IN_FLIGHT, WEB } from "../settings";

const PORT = 18_431;
const WEB_SERVER = new URL("../web.ts", import.meta.url).pathname;
const CRAWLER = new URL("../crawler.ts", import.meta.url).pathname;

/**
 * Pages a second from one crawler process at each number of pages in progress, against a web
 * where every page takes two seconds. Little's law says the rate is in-flight / 2 s.
 */
export async function crawl(lab: Lab) {
  const results = [];
  for (const inFlight of IN_FLIGHT) {
    const web = Bun.spawn(
      pinned(lab.cpus.load, ["bun", WEB_SERVER, String(PORT)]),
      { stdout: "pipe" },
    );
    try {
      await ready(web.stdout);
      const crawler = Bun.spawn(
        pinned(lab.cpus.app, ["bun", CRAWLER, String(PORT), String(inFlight)]),
        {
          // Bun runs at most 256 requests at once unless told otherwise.
          env: { ...Bun.env, BUN_CONFIG_MAX_HTTP_REQUESTS: "8192" },
          stdout: "pipe",
        },
      );
      const output = await new Response(crawler.stdout).text();
      if ((await crawler.exited) !== 0)
        throw new Error(`crawler failed at ${inFlight}`);
      const found = JSON.parse(output.trim().split("\n").at(-1)!);
      const server = await (
        await fetch(`http://127.0.0.1:${PORT}/stats`)
      ).json();
      results.push({
        inFlight,
        expectedPerSecond: inFlight / (WEB.delayMs / 1000),
        pagesPerSecond: round(found.pages / found.seconds, 1),
        cpuMsPerPage: round(found.cpuMsPerPage, 3),
        crawlerCpus: lab.cpus.app.length,
        ...found,
        server,
      });
    } finally {
      web.kill();
      await web.exited;
    }
  }
  return results;
}

async function ready(stdout: ReadableStream<Uint8Array>) {
  const reader = stdout.getReader();
  const { value } = await reader.read();
  if (!new TextDecoder().decode(value).includes("ready"))
    throw new Error("the made-up web did not start");
  reader.releaseLock();
}
