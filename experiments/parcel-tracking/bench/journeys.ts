/** Real courier scans, joined into parcel journeys, and the order in which they reach the server. */
import { seeded } from "@lab/bench-kit/random";
import { Kind } from "../src/scans";
import { UPLOADS } from "./settings";

const DAY = 86_400;
const HOUR = 3600;
const MINUTE = 60;
/** LaDe gives no year. Its times are placed in one that is not a leap year. */
const YEAR_START = Date.UTC(2023, 0, 1) / 1000;
/** The days before each month. */
const MONTH_STARTS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
/** A delivery is joined to a pickup at least this long before it. */
const PICKUP_TO_DELIVERY = 4 * HOUR;

export interface Scan {
  /** The device gives every scan an id, and sends the same id again when it sends the scan again. */
  scanId: number;
  parcelId: number;
  kind: Kind;
  /** Unix seconds. */
  scannedAt: number;
  /** Who made it: `app`, `hub`, or the handheld of a courier. */
  device: string;
}

export interface Upload {
  arrivedAt: number;
  scans: Scan[];
}

/** "MM-DD HH:MM:SS", as LaDe writes it, in Unix seconds. */
export function seconds(time: string): number {
  const [month, day, hour, minute, second] = time.split(/[- :]/).map(Number);
  return YEAR_START + (MONTH_STARTS[month! - 1]! + day! - 1) * DAY + hour! * HOUR + minute! * MINUTE + second!;
}

interface Pickup {
  courier: string;
  orderedAt: number;
  pickedUpAt: number;
}

interface Delivery {
  courier: string;
  outAt: number;
  deliveredAt: number;
}

/** The rows of a LaDe CSV whose day is from `from` to `to`, as objects keyed by the header. */
function rows(csv: string, from: number, to: number): Record<string, string>[] {
  const [head, ...lines] = csv.trim().split("\n");
  const names = head!.split(",");
  const out: Record<string, string>[] = [];
  for (const line of lines) {
    const fields = line.split(",");
    const row = Object.fromEntries(names.map((name, i) => [name, fields[i]!]));
    const day = seconds(`${row.ds!.slice(0, 2)}-${row.ds!.slice(2)} 00:00:00`);
    if (day >= from && day < to) out.push(row);
  }
  return out;
}

/**
 * Journeys of six scans. LaDe has the pickups and the deliveries of one city, not the
 * trip between them, so each delivery takes the oldest free pickup made four hours or
 * more before it, and the two scans at the hub are placed between them.
 */
export function journeys(pickupCsv: string, deliveryCsv: string, firstDay: string, days: number): Scan[][] {
  const from = seconds(`${firstDay} 00:00:00`);
  const to = from + days * DAY;
  const random = seeded(1);
  const pickups: Pickup[] = rows(pickupCsv, from - 3 * DAY, to)
    .filter((row) => row.accept_time && row.pickup_time)
    .map((row) => ({ courier: row.courier_id!, orderedAt: seconds(row.accept_time!), pickedUpAt: seconds(row.pickup_time!) }))
    .filter((pickup) => pickup.orderedAt <= pickup.pickedUpAt)
    .sort((a, b) => a.pickedUpAt - b.pickedUpAt);
  const deliveries: Delivery[] = rows(deliveryCsv, from, to)
    .filter((row) => row.accept_time && row.delivery_time)
    .map((row) => ({ courier: row.courier_id!, outAt: seconds(row.accept_time!), deliveredAt: seconds(row.delivery_time!) }))
    .filter((delivery) => delivery.outAt <= delivery.deliveredAt)
    .sort((a, b) => a.outAt - b.outAt);

  const out: Scan[][] = [];
  let next = 0;
  let free = 0;
  for (const delivery of deliveries) {
    while (next < pickups.length && pickups[next]!.pickedUpAt <= delivery.outAt - PICKUP_TO_DELIVERY) next++;
    if (free >= next) continue;
    const pickup = pickups[free++]!;
    const parcelId = out.length + 1;
    const atHub = pickup.pickedUpAt + (30 + random() * 90) * MINUTE;
    const leftHub = atHub + 30 * MINUTE + random() * (delivery.outAt - atHub - 60 * MINUTE);
    const scan = (kind: Kind, scannedAt: number, device: string): Scan => ({
      scanId: parcelId * 8 + kind,
      parcelId,
      kind,
      scannedAt: Math.round(scannedAt),
      device,
    });
    out.push([
      scan(Kind.Ordered, pickup.orderedAt, "app"),
      scan(Kind.PickedUp, pickup.pickedUpAt, `courier ${pickup.courier}`),
      scan(Kind.AtHub, atHub, "hub"),
      scan(Kind.LeftHub, leftHub, "hub"),
      scan(Kind.OutForDelivery, delivery.outAt, `courier ${delivery.courier}`),
      scan(Kind.Delivered, delivery.deliveredAt, `courier ${delivery.courier}`),
    ]);
  }
  return out;
}

/**
 * The uploads that reach the server, in the order they arrive. The app and the hub are
 * always online. A handheld loses its signal for an hour on some days, keeps the scans it
 * makes, and sends them together, in order, when the hour ends. Some uploads get no
 * answer and are sent again with the same scan ids.
 */
export function uploads(scans: Scan[], seed = 2): Upload[] {
  const random = seeded(seed);
  const [low, high] = UPLOADS.onlineDelaySeconds;
  const delay = () => low + random() * (high - low);
  const offline = new Map<string, { from: number; to: number } | null>();
  const windowOf = (device: string, at: number) => {
    const key = `${device} ${Math.floor(at / DAY)}`;
    if (!offline.has(key)) {
      const [start, end] = UPLOADS.workingHours;
      const from = Math.floor(at / DAY) * DAY + (start + random() * (end - start)) * HOUR;
      offline.set(key, random() < UPLOADS.offlineShare ? { from, to: from + UPLOADS.offlineMinutes * MINUTE } : null);
    }
    return offline.get(key);
  };

  const held = new Map<string, Upload>();
  const sent: Upload[] = [];
  for (const scan of [...scans].sort((a, b) => a.scannedAt - b.scannedAt)) {
    const window = scan.device.startsWith("courier") ? windowOf(scan.device, scan.scannedAt) : null;
    if (window && scan.scannedAt >= window.from && scan.scannedAt < window.to) {
      const key = `${scan.device} ${window.from}`;
      if (!held.has(key)) {
        const upload = { arrivedAt: window.to + delay(), scans: [] };
        held.set(key, upload);
        sent.push(upload);
      }
      held.get(key)!.scans.push(scan);
    } else sent.push({ arrivedAt: scan.scannedAt + delay(), scans: [scan] });
  }
  const again = sent
    .filter(() => random() < UPLOADS.resendShare)
    .map((upload) => ({ ...upload, arrivedAt: upload.arrivedAt + UPLOADS.resendAfterSeconds }));
  return [...sent, ...again].sort((a, b) => a.arrivedAt - b.arrivedAt);
}
