/** Sizes that a trial on a small machine can turn down. */

/** Seconds of the film to use. The whole film is 734 seconds. */
export const FILM_SECONDS = Number(Bun.env.FILM_SECONDS ?? 734);
export const FFMPEG = Bun.env.FFMPEG ?? "ffmpeg";

/** Pieces the convert run cuts the film into, in seconds. */
export const PIECE_SECONDS = [2, 4, 10];
/** One quality setting for every convert encode, so only the cuts differ. */
export const CRF = 23;

/** The player's pieces, in seconds. */
export const SEGMENT_SECONDS = 4;
/** Apple's ladder for HLS, cut to six rungs. The film is 2.4 to 1, so each picture is wider than 16 to 9. */
export const LADDER = [
  { name: "416x174", width: 416, kbps: 145 },
  { name: "640x266", width: 640, kbps: 365 },
  { name: "768x320", width: 768, kbps: 730 },
  { name: "960x400", width: 960, kbps: 2000 },
  { name: "1280x534", width: 1280, kbps: 3000 },
  { name: "1920x800", width: 1920, kbps: 6000 },
];
/** The player stops asking for pieces when this much is waiting to play. */
export const BUFFER_SECONDS = 30;
/** A viewer leaves this long after pressing play, finished or not. */
export const LEAVE_SECONDS = 2 * FILM_SECONDS;
/** A phone network's round trip. The traces hold throughput only. */
export const RTT_MS = Number(Bun.env.RTT_MS ?? 100);
/** How many of the 3G logs to play, those with the longest dead stretch first. All of them when 0. */
export const TRACES = Number(Bun.env.TRACES ?? 0);

/** The upload link. */
export const LINK_MBIT = Number(Bun.env.LINK_MBIT ?? 100);
/** The link drops at random, on average once in this many seconds. */
export const DROP_SECONDS = Number(Bun.env.DROP_SECONDS ?? 30);
/** Bytes of the source file to upload. The whole file when 0. */
export const UPLOAD_BYTES = Number(Bun.env.UPLOAD_BYTES ?? 0);
export const PART_MB = [1, 8, 64];
/** An upload that has not finished by then is given up. */
export const UPLOAD_LIMIT_SECONDS = 1200;

/** The view counter's clients and how long each way runs. */
export const VIEW_CLIENTS = 64;
export const VIEW_SECONDS = Number(Bun.env.VIEW_SECONDS ?? 30);
/** The view log is added up into the counts this often. */
export const ROLL_SECONDS = 5;
