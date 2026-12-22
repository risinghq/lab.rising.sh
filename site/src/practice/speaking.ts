// Whether spoken words are still on their way into an answer. Sending locks the
// answer, so words or points that arrive after it would be lost.

const UNSETTLED = [
  ...["opening", "recording", "writing"].map((state) => `speech-input[data-state="${state}"]`),
  "spoken-points[data-writing]",
].join();

const CHANGE = "speaking";

export function isSpeaking(scope: ParentNode = document): boolean {
  return scope.querySelector(UNSETTLED) !== null;
}

/** An element calls this after it changed what `isSpeaking` reads. */
export function announceSpeaking(): void {
  document.dispatchEvent(new Event(CHANGE));
}

export function onSpeaking(draw: () => void): void {
  document.addEventListener(CHANGE, draw);
}
