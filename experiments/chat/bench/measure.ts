import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { comeBack } from "./runs/come-back";
import { killed } from "./runs/killed";
import { missed } from "./runs/missed";
import { open } from "./runs/open";
import { passing } from "./runs/passing";
import { receipts } from "./runs/receipts";
import { redisGone } from "./runs/redis-gone";
import { saves } from "./runs/saves";
import { size } from "./runs/size";
import { onlineOf, PEOPLE } from "./world";

const DIRECTORY = `${Bun.env.BENCH_DIR ?? "/var/tmp"}/chat-bench`;

const lab = await Lab.open(DIRECTORY);
try {
  await measure({
    lab,
    runs: { size, saves, open, passing, missed, killed, redisGone, comeBack, receipts },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, people: PEOPLE, online: onlineOf().length },
  });
} finally {
  await lab.close();
}
process.exit(0);
