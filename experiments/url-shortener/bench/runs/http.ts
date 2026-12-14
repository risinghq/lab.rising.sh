import { flushRedis } from "../containers";
import { Fleet } from "../fleet";
import { load } from "../load";
import { seeded, zipf } from "../popularity";
import { warmRedis } from "../seed";

/** Serves one copy over HTTP in this thread and sends it load from another process. */
export async function oneServerOverHttp(codes: string[]) {
  await flushRedis();
  await warmRedis(codes.slice(0, codes.length / 2));
  const fleet = await Fleet.start({ servers: 1 });
  const http = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => fleet.servers[0]!.handle(r) });

  const run = async (mode: "viral" | "mixed") => {
    const client = Bun.spawn(["bun", import.meta.path, http.url.href, mode], {
      stdin: new Blob([JSON.stringify(codes)]),
      stdout: "pipe",
    });
    return JSON.parse(await new Response(client.stdout).text());
  };
  const result = { viral: await run("viral"), mixed: await run("mixed") };
  await http.stop(true);
  await fleet.stop();
  return result;
}

if (import.meta.main) {
  const [origin, mode] = Bun.argv.slice(2);
  const codes: string[] = await Bun.stdin.json();
  const pick = mode === "viral" ? () => 0 : zipf(codes.length, seeded(7));
  const { statuses, latencyMs, sent } = await load({
    perSecond: 2500,
    seconds: 20,
    send: async () => {
      const response = await fetch(`${origin}${codes[pick()]}`, { redirect: "manual" });
      await response.arrayBuffer();
      return response.status;
    },
  });
  console.log(JSON.stringify({ sent, statuses, latencyMs }));
  process.exit(0);
}
