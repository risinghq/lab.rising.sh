import type { Sheet, State } from "./editor.ts";

/** A diagram to try changes on. Only this page holds it, so a reload starts again. */
export function scratchSheet(start: string): Sheet {
  let state: State = { text: start };
  const draws: (() => void)[] = [];
  return {
    id: "scratch",
    isOpen: true,
    earlier: [],
    start,
    get text() {
      return state.text;
    },
    get places() {
      return state.places;
    },
    save(next) {
      state = next;
      for (const draw of draws) draw();
    },
    subscribe(draw) {
      draws.push(draw);
      draw();
    },
  };
}
