import { LONGEST_SPEECH, type SpeechTokenReply } from "../../shared/speech.ts";
import { refuse, type Env } from "../env.ts";
import { addressOf, guard } from "../guard.ts";

const DOLLARS_PER_SECOND = 0.27 / 3600;
/** Time to connect and to get the last words. */
const SPARE_SECONDS = 15;

/**
 * Lets the browser open one live connection to the speech model. The browser
 * holds that connection, so the longest recording is charged up front.
 */
export async function speechToken(request: Request, env: Env): Promise<Response> {
  const refused = await guard(request, env);
  if (refused) return refused;
  if (!env.ELEVENLABS_API_KEY) return refuse(503, "Live words are off");

  const meter = env.METER.getByName("site");
  if (!(await meter.admit(addressOf(request), "speech")))
    return refuse(503, "The budget of today is spent");

  const seconds = LONGEST_SPEECH + SPARE_SECONDS;
  try {
    const response = await fetch(
      `https://api.elevenlabs.io/v1/single-use-token/realtime_scribe?max_session_duration_seconds=${seconds}`,
      { method: "POST", headers: { "xi-api-key": env.ELEVENLABS_API_KEY } },
    );
    if (!response.ok) throw new Error(`The speech service answered ${response.status}`);
    const { token } = await response.json<SpeechTokenReply>();
    await meter.spend("speech", LONGEST_SPEECH * DOLLARS_PER_SECOND);
    return Response.json({ token } satisfies SpeechTokenReply);
  } catch (error) {
    console.error(error);
    return refuse(502, "The speech service did not answer");
  }
}
