/** Courier scans in Shanghai from LaDe (Cainiao, KDD 2023), CC BY-NC 4.0. */
const LADE = "https://huggingface.co/datasets/Cainiao-AI/LaDe/resolve/main";
export const PICKUPS = `${LADE}/pickup/pickup_sh.csv`;
export const DELIVERIES = `${LADE}/delivery/delivery_sh.csv`;

/** Both files hold a full day of scans from early June. */
export const REPLAY = {
  firstDay: "06-05",
  days: Number(Bun.env.DAYS ?? 14),
  connections: 16,
  /** The replay stops this many times to compare what each parcel shows with the truth. */
  checks: 20,
};

export const UPLOADS = {
  /** A handheld that is online sends a scan this many seconds after it is made. */
  onlineDelaySeconds: [1, 10] as const,
  /** The share of courier days with one hour out of signal, somewhere in the working day. */
  offlineShare: 0.05,
  offlineMinutes: 60,
  workingHours: [8, 19] as const,
  /** The share of uploads that get no answer and go again. */
  resendShare: 0.02,
  resendAfterSeconds: 30,
};

export const READS = {
  /** Both tables fit in shared_buffers. At 20 million they did not, and reads waited on the disk. */
  parcels: Number(Bun.env.READ_PARCELS ?? 2_000_000),
  perSecond: 7000,
  connections: 400,
  warmSeconds: 3,
  seconds: 20,
};

export const TELL = {
  perSecond: 500,
  connections: 2000,
  warmSeconds: 3,
  seconds: 40,
  /** The push service fails for this long, from this second of the run. */
  outage: { fromSecond: 15, seconds: 10 },
  pushMs: 80,
  /** In an outage the push service answers with an error after this long. */
  failMs: 3000,
  /** The scan service and the relay give up on a push after this long. */
  timeoutMs: 2000,
  /** The relay takes this many messages at a time, and holds each one for this long. */
  relayBatch: 200,
  leaseSeconds: 5,
  retrySeconds: 1,
};
