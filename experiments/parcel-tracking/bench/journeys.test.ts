import { expect, test } from "bun:test";
import { Kind } from "../src/scans";
import { type Scan, seconds, uploads } from "./journeys";
import { UPLOADS } from "./settings";

const DAYS = 200;
const START = seconds("06-01 00:00:00");

/** One courier scanning every five minutes of the working day, and the app scanning too. */
function scansOfDays(): Scan[] {
  const out: Scan[] = [];
  for (let day = 0; day < DAYS; day++)
    for (let minute = 8 * 60; minute < 19 * 60; minute += 5)
      for (const device of ["courier 7", "app"]) {
        const parcelId = out.length + 1;
        out.push({ scanId: parcelId * 8, parcelId, kind: Kind.PickedUp, scannedAt: START + day * 86_400 + minute * 60, device });
      }
  return out;
}

test("a handheld out of signal sends its scans together, and a resend repeats the same ids", () => {
  const scans = scansOfDays();
  const arriving = uploads(scans);

  const held = arriving.filter((upload) => upload.scans.length > 1);
  expect(held.length).toBeGreaterThan(0);
  for (const { arrivedAt, scans: inside } of held) {
    expect(inside.every(({ device }) => device === "courier 7")).toBe(true);
    const times = inside.map(({ scannedAt }) => scannedAt);
    expect(Math.max(...times) - Math.min(...times)).toBeLessThan(UPLOADS.offlineMinutes * 60);
    expect(arrivedAt).toBeGreaterThan(Math.max(...times));
  }

  const counts = new Map<number, number>();
  for (const upload of arriving) for (const { scanId } of upload.scans) counts.set(scanId, (counts.get(scanId) ?? 0) + 1);
  expect(scans.every(({ scanId }) => counts.has(scanId))).toBe(true);
  const twice = scans.filter(({ scanId }) => counts.get(scanId) === 2);
  expect(twice.length).toBeGreaterThan(0);
  const ids = (upload: (typeof arriving)[number]) => upload.scans.map(({ scanId }) => scanId).join();
  for (const { scanId } of twice) {
    const [first, second] = arriving.filter((upload) => upload.scans.some((scan) => scan.scanId === scanId));
    expect(ids(second!)).toBe(ids(first!));
    expect(second!.arrivedAt - first!.arrivedAt).toBeCloseTo(UPLOADS.resendAfterSeconds);
  }
});
