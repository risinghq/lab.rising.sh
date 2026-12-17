import { runLoader } from "@lab/bench-kit/loader";
import { seeded } from "@lab/bench-kit/random";
import { Kind } from "../src/scans";

export type Traffic =
  /** Customers open the page of a random parcel, which reads it one of two ways. */
  | { kind: "read"; path: "history" | "answer"; parcels: number }
  /** Couriers deliver parcels, one new parcel for each scan. */
  | { kind: "scan" };

/** Parcel ids of each load process start here, so two processes never send the same one. */
const SCAN_IDS_PER_PROCESS = 1_000_000_000;

await runLoader<Traffic>(({ index, traffic }) => {
  if (traffic.kind === "read") {
    const random = seeded(index + 1);
    return () => {
      const id = 1 + Math.floor(random() * traffic.parcels);
      return Buffer.from(`GET /${traffic.path}/${id} HTTP/1.1\r\nHost: lab\r\n\r\n`);
    };
  }
  let parcelId = (index + 1) * SCAN_IDS_PER_PROCESS;
  return () => {
    parcelId++;
    const body = JSON.stringify({ scanId: parcelId * 8 + Kind.Delivered, parcelId, kind: Kind.Delivered, scannedAt: Date.now() });
    return Buffer.from(
      `POST /scans HTTP/1.1\r\nHost: lab\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
    );
  };
});
