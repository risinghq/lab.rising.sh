/** The longest recording, in seconds. */
export const LONGEST_SPEECH = 120;

/** Room for the longest recording in a browser that ignores the bit rate we ask for. */
export const MAX_SPEECH_BYTES = 2_500_000;

/** Words that a speech model mishears unless it is told to expect them. */
export const TERMS = [
  "API",
  "Redis",
  "Kafka",
  "Postgres",
  "DynamoDB",
  "WebSocket",
  "CDN",
  "load balancer",
  "cache",
  "queue",
  "shard",
  "replica",
  "quorum",
  "geohash",
  "token bucket",
  "idempotency key",
  "CRDT",
  "Lua script",
  "429",
  "Retry-After",
  "QPS",
  "p99",
];

export interface SpeechTokenReply {
  /** Opens one live connection to the speech model. */
  token: string;
}

export interface SpeechReply {
  /** Empty when nobody spoke. */
  text: string;
}
