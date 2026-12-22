/**
 * Uploads the source film over a link that drops at random, as one request
 * that starts again from zero and in parts of each size where only the part in
 * flight is sent again. Each way runs once for every seed of the drops: one
 * draw decides whether a drop lands early or late in a long request.
 */
import { seeded } from "@lab/bench-kit/random";
import { statSync } from "node:fs";
import { round, type Lab } from "../lab";
import { DROP_SECONDS, LINK_MBIT, PART_MB, RTT_MS, UPLOAD_BYTES, UPLOAD_LIMIT_SECONDS } from "../settings";

const PORT = 18_091;
const CHUNK = 64 * 1024;
const SEEDS = [1, 2, 3, 4, 5];

export async function upload(lab: Lab) {
  const bytes = UPLOAD_BYTES || statSync(lab.film).size;
  const file = Bun.file(lab.film).slice(0, bytes);
  const expected = new Bun.CryptoHasher("sha256").update(await file.bytes()).digest("hex");
  const server = await lab.server(PORT);
  try {
    const sizes: Record<string, number> = { whole: bytes };
    for (const mb of PART_MB) sizes[`${mb}MB`] = mb * 2 ** 20;
    const ways: Record<string, object[]> = {};
    for (const [way, partBytes] of Object.entries(sizes)) {
      const runs: object[] = [];
      for (const seed of SEEDS) runs.push({ seed, ...(await send(file, partBytes, `${way}_${seed}`, expected, seed)) });
      ways[way] = runs;
    }
    return { bytes, linkMbit: LINK_MBIT, dropSeconds: DROP_SECONDS, rttMs: RTT_MS, ways };
  } finally {
    await server.stop();
  }
}

/** Sends the file in parts of `partBytes`, and each part again until it arrives whole. */
async function send(file: Blob, partBytes: number, name: string, expected: string, seed: number) {
  const drops = new Drops(seeded(seed));
  const upload = `${name}_${Date.now()}`;
  const count = Math.ceil(file.size / partBytes);
  const started = performance.now();
  const elapsed = () => performance.now() - started;
  let sent = 0;
  let resent = 0;
  let requests = 0;
  for (let n = 0; n < count; n++) {
    const data = await file.slice(n * partBytes, (n + 1) * partBytes).bytes();
    const sha = new Bun.CryptoHasher("sha256").update(data).digest("hex");
    for (;;) {
      if (elapsed() > UPLOAD_LIMIT_SECONDS * 1000) {
        return { finished: false, seconds: UPLOAD_LIMIT_SECONDS, sentBytes: sent, resentBytes: resent, requests, drops: drops.passed };
      }
      requests++;
      const body = new Paced(data);
      const abort = new AbortController();
      const dropIn = drops.next(elapsed()) - elapsed();
      const timer = setTimeout(() => abort.abort(), dropIn);
      try {
        const response = await fetch(`http://127.0.0.1:${PORT}/part/${upload}/${n}`, {
          method: "PUT",
          headers: { "x-sha256": sha },
          body: body.stream(),
          signal: abort.signal,
        });
        clearTimeout(timer);
        if (response.status !== 201) throw new Error(`A part came back ${response.status}`);
        sent += body.sent;
        // The answer comes back one round trip after the last byte.
        await Bun.sleep(RTT_MS);
        break;
      } catch (error) {
        clearTimeout(timer);
        if (!abort.signal.aborted) throw error;
        sent += body.sent;
        resent += body.sent;
        drops.passed++;
        // A new connection: TCP and TLS each take a round trip.
        await Bun.sleep(2 * RTT_MS);
      }
    }
  }
  const done = (await (await fetch(`http://127.0.0.1:${PORT}/done/${upload}/${count}`, { method: "POST" })).json()) as {
    bytes: number;
    sha256: string;
  };
  return {
    finished: true,
    seconds: round(elapsed() / 1000),
    sentBytes: sent,
    resentBytes: resent,
    requests,
    drops: drops.passed,
    sameFile: done.sha256 === expected && done.bytes === file.size,
  };
}

/** The moments the link drops, in ms since the upload began. The gaps are random with a mean of DROP_SECONDS. */
class Drops {
  passed = 0;
  private at = 0;

  constructor(private readonly random: () => number) {
    this.advance();
  }

  /** The next drop after `now`. */
  next(now: number): number {
    while (this.at <= now) this.advance();
    return this.at;
  }

  private advance() {
    this.at += -Math.log(1 - this.random()) * DROP_SECONDS * 1000;
  }
}

/** A request body that leaves no faster than the link carries it. */
class Paced {
  sent = 0;

  constructor(private readonly data: Uint8Array) {}

  stream(): ReadableStream<Uint8Array> {
    const bytesPerMs = (LINK_MBIT * 1e6) / 8 / 1000;
    const started = performance.now();
    return new ReadableStream({
      pull: async (controller) => {
        if (this.sent >= this.data.length) return controller.close();
        const size = Math.min(CHUNK, this.data.length - this.sent);
        const wait = (this.sent + size) / bytesPerMs - (performance.now() - started);
        if (wait > 0) await Bun.sleep(wait);
        controller.enqueue(this.data.subarray(this.sent, this.sent + size));
        this.sent += size;
      },
    });
  }
}
