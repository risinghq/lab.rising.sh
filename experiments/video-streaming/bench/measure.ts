/** Converts, plays, uploads and counts. `bun run measure NAME…` does only those runs. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { abr } from "./runs/abr";
import { convert } from "./runs/convert";
import { upload } from "./runs/upload";
import { views } from "./runs/views";
import { BUFFER_SECONDS, DROP_SECONDS, FILM_SECONDS, LADDER, LINK_MBIT, RTT_MS, SEGMENT_SECONDS } from "./settings";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/video-streaming-bench`);
try {
  await measure({
    lab,
    runs: { convert, abr, upload, views },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: {
      share: lab.cpus,
      cores: lab.cores.length,
      filmSeconds: FILM_SECONDS,
      ladder: LADDER,
      pieceSeconds: SEGMENT_SECONDS,
      bufferSeconds: BUFFER_SECONDS,
      rttMs: RTT_MS,
      linkMbit: LINK_MBIT,
      dropSeconds: DROP_SECONDS,
      trips: lab.traces.length,
    },
  });
} finally {
  await lab.close();
}
process.exit(0);
