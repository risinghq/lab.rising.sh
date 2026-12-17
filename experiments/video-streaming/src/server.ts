/**
 * Serves the film's pieces at the speed a phone on a trip got, and takes
 * uploads one part at a time.
 *
 * GET /piece/RUNG/NNNN.ts with `x-trip` (which log) and `x-start` (when the
 * player started, in ms since 1970) sends the piece no faster than that trip's
 * network carried bytes at that moment, after one round trip.
 *
 * PUT /part/UPLOAD/N with `x-sha256` keeps the part only when its bytes match.
 * POST /done/UPLOAD/COUNT joins the parts and answers with the whole file's hash.
 */
import { createWriteStream, mkdirSync, renameSync, rmSync } from "node:fs";
import { Link, type Step } from "./trace";

interface Settings {
  port: number;
  ladder: string;
  uploads: string;
  trips: string;
  rttMs: number;
}

const settings: Settings = JSON.parse(Bun.env.SETTINGS!);
const links = ((await Bun.file(settings.trips).json()) as Step[][]).map((steps) => new Link(steps));
const CHUNK = 16 * 1024;
const TICK_MS = 10;

Bun.serve({
  port: settings.port,
  idleTimeout: 0,
  // Bun refuses a body over 128 MB by default, and the whole film is one upload.
  maxRequestBodySize: 2 ** 32,
  async fetch(request) {
    const [, kind, a, b] = new URL(request.url).pathname.split("/");
    if (request.method === "GET" && kind === "piece") return piece(request, `${a}/${b}`);
    if (request.method === "PUT" && kind === "part") return part(request, a!, Number(b));
    if (request.method === "POST" && kind === "done") return done(a!, Number(b));
    return new Response("not found", { status: 404 });
  },
});
process.send?.("listening");

async function piece(request: Request, path: string): Promise<Response> {
  if (!/^\w+\/\d{4}\.ts$/.test(path)) return new Response("bad piece", { status: 400 });
  const body = await Bun.file(`${settings.ladder}/${path}`).bytes();
  const link = links[Number(request.headers.get("x-trip"))]!;
  const start = Number(request.headers.get("x-start"));
  await Bun.sleep(settings.rttMs);
  const from = link.bytesBy(Date.now() - start);
  let sent = 0;
  let gone = false;
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (sent >= body.length) return controller.close();
        let allowed = Math.floor(link.bytesBy(Date.now() - start) - from) - sent;
        while (allowed <= 0) {
          await Bun.sleep(TICK_MS);
          if (gone) return;
          allowed = Math.floor(link.bytesBy(Date.now() - start) - from) - sent;
        }
        const end = Math.min(body.length, sent + Math.min(allowed, CHUNK));
        controller.enqueue(body.subarray(sent, end));
        sent = end;
      },
      cancel() {
        gone = true;
      },
    }),
    { headers: { "content-length": String(body.length) } },
  );
}

async function part(request: Request, upload: string, n: number): Promise<Response> {
  if (!/^\w+$/.test(upload) || !Number.isInteger(n)) return new Response("bad part", { status: 400 });
  const folder = `${settings.uploads}/${upload}`;
  mkdirSync(folder, { recursive: true });
  const partial = `${folder}/${n}.partial`;
  const hash = new Bun.CryptoHasher("sha256");
  const file = createWriteStream(partial);
  try {
    for await (const chunk of request.body!) {
      hash.update(chunk);
      if (!file.write(chunk)) await new Promise((resolve) => file.once("drain", resolve));
    }
  } catch {
    // The link dropped. The client sends this part again.
    file.destroy();
    rmSync(partial, { force: true });
    return new Response("dropped", { status: 499 });
  }
  await new Promise((resolve) => file.end(resolve));
  if (hash.digest("hex") !== request.headers.get("x-sha256")) {
    rmSync(partial, { force: true });
    return new Response("hash differs", { status: 422 });
  }
  renameSync(partial, `${folder}/${n}`);
  return new Response(null, { status: 201 });
}

async function done(upload: string, count: number): Promise<Response> {
  if (!/^\w+$/.test(upload)) return new Response("bad upload", { status: 400 });
  const folder = `${settings.uploads}/${upload}`;
  const hash = new Bun.CryptoHasher("sha256");
  let bytes = 0;
  for (let n = 0; n < count; n++) {
    const data = await Bun.file(`${folder}/${n}`).bytes();
    hash.update(data);
    bytes += data.length;
  }
  rmSync(folder, { recursive: true, force: true });
  return Response.json({ bytes, sha256: hash.digest("hex") });
}
