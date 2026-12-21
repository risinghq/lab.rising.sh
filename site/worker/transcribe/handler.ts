import { MAX_SPEECH_BYTES, type SpeechReply } from "../../shared/speech.ts";
import { refuse, type Env } from "../env.ts";
import { addressOf, guard } from "../guard.ts";

const MODEL = "@cf/openai/whisper-large-v3-turbo";
const DOLLARS_PER_SECOND = 0.00051 / 60;

/** Without this the model writes no capitals or punctuation, and misspells terms. */
const VOCABULARY =
  "Terms: API, Redis, Kafka, Postgres, DynamoDB, WebSocket, CDN, load balancer, cache, queue, " +
  "shard, replica, quorum, geohash, token bucket, idempotency key, CRDT, Lua script, 429, " +
  "Retry-After, QPS, p99.";

/** Writes out one recording. Nothing keeps the audio or the text. */
export async function transcribe(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const refused = await guard(request, env);
  if (refused) return refused;
  if (!request.headers.get("content-type")?.startsWith("audio/"))
    return refuse(415, "Send a recording");
  if (Number(request.headers.get("content-length") ?? Infinity) > MAX_SPEECH_BYTES)
    return refuse(413, "The recording is too long");
  const audio = await request.arrayBuffer();
  if (audio.byteLength === 0) return refuse(400, "The recording is empty");

  const meter = env.METER.getByName("site");
  if (!(await meter.admit(addressOf(request)))) return refuse(503, "The budget of today is spent");

  try {
    const { text, transcription_info } = await env.AI.run(MODEL, {
      audio: Buffer.from(audio).toString("base64"),
      vad_filter: true,
      initial_prompt: VOCABULARY,
    });
    ctx.waitUntil(meter.spend((transcription_info?.duration ?? 0) * DOLLARS_PER_SECOND));
    return Response.json({ text: text.trim() } satisfies SpeechReply);
  } catch (error) {
    console.error(error);
    return refuse(502, "The recording could not be written out");
  }
}
