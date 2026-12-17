/**
 * A stand-in for the service that sends a message to the customer's phone. It takes a
 * fixed time for each push, and during an outage it waits longer and fails.
 */
import { Histogram } from "@lab/bench-kit/histogram";

const { port, pushMs, failMs } = JSON.parse(Bun.env.SETTINGS!) as { port: number; pushMs: number; failMs: number };

let outage = { from: 0, to: 0 };
let pushes = 0;
const parcels = new Set<number>();
/** From the scan to the push, in milliseconds. */
const delay = new Histogram();

Bun.serve({
  port,
  routes: {
    "/push": {
      POST: async (request) => {
        const { parcelId, scannedMs } = (await request.json()) as { parcelId: number; scannedMs: number };
        const now = Date.now();
        if (now >= outage.from && now < outage.to) {
          await Bun.sleep(failMs);
          return new Response(null, { status: 503 });
        }
        await Bun.sleep(pushMs);
        pushes++;
        parcels.add(parcelId);
        delay.add(Date.now() - scannedMs);
        return new Response(null, { status: 204 });
      },
    },
    "/outage": {
      POST: async (request) => {
        outage = (await request.json()) as typeof outage;
        return new Response(null, { status: 204 });
      },
    },
    "/report": () => Response.json({ pushes, parcels: parcels.size, delay: delay.buckets }),
  },
});
process.send!("listening");
