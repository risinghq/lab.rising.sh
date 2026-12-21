import type { Sheet } from "./editor.ts";
import { session } from "./session.ts";

const open = () => (session.view === "results" ? undefined : session.attempt.steps[session.view]!);

/** The open step of the run. It stands on the parts that the earlier steps added. */
export const runSheet: Sheet = {
  get id() {
    return session.view;
  },
  get isOpen() {
    return session.view !== "results";
  },
  get earlier() {
    const texts = session.attempt.steps.map((work) => work.edges);
    return session.view === "results" ? texts : texts.slice(0, session.view);
  },
  get text() {
    return open()?.edges ?? "";
  },
  get places() {
    return session.attempt.places;
  },
  save({ text, places }) {
    if (places !== session.attempt.places) session.place(places);
    if (session.view !== "results" && text !== open()!.edges) {
      session.update(session.view, { edges: text });
    }
  },
  subscribe: (draw) => session.subscribe(draw),
};
