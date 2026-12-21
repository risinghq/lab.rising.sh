/** The longest recording, in seconds. */
export const LONGEST_SPEECH = 120;

/** Room for the longest recording in a browser that ignores the bit rate we ask for. */
export const MAX_SPEECH_BYTES = 2_500_000;

export interface SpeechReply {
  /** Empty when nobody spoke. */
  text: string;
}
