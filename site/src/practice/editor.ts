import {
  addPart,
  cleanName,
  connect,
  joinSteps,
  keyOf,
  relabel,
  removeEdge,
  removePart,
  rename,
  type Diagram,
  type DrawnEdge,
  type Edge,
} from "../../shared/diagram.ts";
import { applyEdits, type DiagramEdit } from "../../shared/edits.ts";
import { LIMITS } from "../../shared/interview.ts";
import type { Places } from "./layout.ts";

/** A command with more changes than this is summed up in one sentence. */
const MAX_SAID = 3;

/** What the reader has in hand on the canvas. */
export type Selection =
  | { kind: "none" }
  | { kind: "arrow"; line: number }
  | { kind: "part"; key: string }
  | { kind: "connecting"; from: string };

const NONE: Selection = { kind: "none" };

/** What one action changes, and so what an undo brings back. */
export interface State {
  text: string;
  places?: Places;
}

/** Where a diagram lives. The editor changes it only through `save`. */
export interface Sheet extends Readonly<State> {
  /** The editor forgets its selection and its history when this changes. */
  readonly id: string | number;
  /** A closed sheet keeps its text, and its components can still be moved. */
  readonly isOpen: boolean;
  /** The texts that this one adds to. */
  readonly earlier: string[];
  /** The text that a reset brings back. */
  readonly start?: string;
  save(state: State): void;
  /** Calls `draw` now and after every change. */
  subscribe(draw: () => void): void;
}

const BLANK: Sheet = {
  id: "blank",
  isOpen: false,
  earlier: [],
  text: "",
  save: () => {},
  subscribe: (draw) => draw(),
};

/**
 * The diagram of the open sheet and what is selected in it. The drawing, its
 * tools and its text share this one, so none of them knows the others.
 */
class Editor {
  diagram: Diagram = { nodes: [], edges: [] };
  selection: Selection = NONE;
  /** What the last action did, or why it did nothing. */
  message = "";
  #listeners: (() => void)[] = [];
  #sheet = BLANK;
  /** The id and the text that the history belongs to. */
  #known: { id?: string | number; text?: string } = {};
  #isSaving = false;
  #past: State[] = [];
  #future: State[] = [];
  /** Changes in a row with the same name are one step of the history. */
  #run?: string;

  open(sheet: Sheet): void {
    this.#sheet = sheet;
    sheet.subscribe(() => this.#take());
  }

  subscribe(draw: () => void): void {
    this.#listeners.push(draw);
    draw();
  }

  get isOpen(): boolean {
    return this.#sheet.isOpen;
  }

  get text(): string {
    return this.#sheet.text;
  }

  get places(): Places | undefined {
    return this.#sheet.places;
  }

  get canUndo(): boolean {
    return this.#past.length > 0;
  }

  get canRedo(): boolean {
    return this.#future.length > 0;
  }

  get canReset(): boolean {
    const { start, text, places } = this.#sheet;
    return start !== undefined && (text !== start || places !== undefined);
  }

  nameOf(key: string): string {
    return this.diagram.nodes.find((node) => node.key === key)?.name ?? key;
  }

  get selectedArrow(): DrawnEdge | undefined {
    const { selection } = this;
    if (selection.kind !== "arrow") return undefined;
    return this.diagram.edges.find((edge) => edge.line === selection.line);
  }

  select(selection: Selection): void {
    this.#settle(this.isOpen ? selection : NONE);
    this.#draw();
  }

  clear(): void {
    this.select(NONE);
  }

  /** The reader rewrote the text, so a selected line may be another one now. */
  type(text: string): void {
    this.#write(text, NONE, "", "typing");
  }

  add(name: string): boolean {
    const key = keyOf(name);
    if (!key) return this.#say("Give the component a name.");
    if (this.#has(key)) return this.#say(`${this.nameOf(key)} is already in the diagram.`);
    return this.#write(addPart(this.text, name), NONE, `Added ${cleanName(name)}.`);
  }

  /** Ends a connection that `connecting` began, and selects the new arrow. */
  connectTo(key: string): void {
    if (this.selection.kind !== "connecting") return;
    const [from, to] = [this.nameOf(this.selection.from), this.nameOf(key)];
    const text = connect(this.text, { from, to, label: "" });
    const line = text.split("\n").length - 1;
    this.#write(text, { kind: "arrow", line }, `Connected ${from} to ${to}.`);
  }

  /** Adds the arrows that the reader took from their own answer. */
  addArrows(edges: Edge[]): boolean {
    const said = edges.length === 1 ? "Added 1 arrow." : `Added ${edges.length} arrows.`;
    return this.#write(connect(this.text, ...edges), NONE, said);
  }

  /** Makes the changes of one command, which one undo takes back. */
  apply(edits: DiagramEdit[]): boolean {
    const { text, renamed, done, refused } = applyEdits(this.#sheet.earlier, this.text, edits);
    if (done.length === 0) return this.#say(refused.join(" "));
    let { places } = this;
    for (const [before, after] of renamed) {
      const place = places?.[before];
      if (place) places = { ...places, [after]: place };
    }
    const said = done.length > MAX_SAID ? [`Made ${done.length} changes.`] : done;
    return this.#save({ text, places }, NONE, [...said, ...refused].join(" "));
  }

  relabel(label: string): void {
    const { selection } = this;
    if (selection.kind === "arrow")
      this.#write(relabel(this.text, selection.line, label), selection);
  }

  rename(name: string): void {
    const { selection, places } = this;
    if (selection.kind !== "part") return;
    const key = keyOf(name);
    if (!key || name === this.nameOf(selection.key)) return;
    if (key !== selection.key && this.#has(key)) {
      this.#say(`${this.nameOf(key)} is already in the diagram.`);
      return;
    }
    const place = places?.[selection.key];
    this.#save(
      {
        text: rename(this.text, selection.key, name),
        places: place ? { ...places, [key]: place } : places,
      },
      { kind: "part", key },
    );
  }

  remove(): void {
    const { selection, text } = this;
    const arrow = this.selectedArrow;
    if (arrow) {
      const said = `Removed the arrow from ${this.nameOf(arrow.from)} to ${this.nameOf(arrow.to)}.`;
      this.#write(removeEdge(text, arrow.line!), NONE, said);
    } else if (selection.kind === "part") {
      const name = this.nameOf(selection.key);
      if (this.owns(selection.key)) {
        this.#write(removePart(text, selection.key), NONE, `Removed ${name}.`);
      } else this.#say(`An earlier step added ${name}. Remove it there.`);
    }
  }

  /** True when the open sheet added the component. */
  owns(key: string): boolean {
    return this.diagram.nodes.some((node) => node.key === key && node.current);
  }

  /** Nudges of one component, one after another, are undone together. */
  move(places: Places, nudged?: string): void {
    const run = nudged === undefined ? undefined : `nudge ${nudged}`;
    this.#save({ text: this.text, places }, this.selection, this.message, run);
  }

  tidy(): void {
    this.#save({ text: this.text }, this.selection);
  }

  undo(): void {
    this.#step(this.#past, this.#future);
  }

  redo(): void {
    this.#step(this.#future, this.#past);
  }

  reset(): void {
    const { start } = this.#sheet;
    if (start !== undefined) this.#save({ text: start }, NONE, "Back to the start.");
  }

  #has(key: string): boolean {
    return this.diagram.nodes.some((node) => node.key === key);
  }

  #write(text: string, selection: Selection, message = "", run?: string): boolean {
    return this.#save({ text, places: this.places }, selection, message, run);
  }

  /** Every change that an undo takes back goes through here. */
  #save(state: State, selection: Selection, message = "", run?: string): boolean {
    if (!this.isOpen && state.text !== this.text) return false;
    if (state.text.length > LIMITS.edges) {
      return this.#say(`A step holds at most ${LIMITS.edges} characters of diagram.`);
    }
    if (run === undefined || run !== this.#run) this.#past.push(this.#state());
    this.#future = [];
    this.#run = run;
    this.#put(state, selection, message);
    return true;
  }

  #step(from: State[], to: State[]): void {
    const state = from.pop();
    if (!state) return;
    to.push(this.#state());
    this.#run = undefined;
    this.#put(state, NONE);
  }

  #state(): State {
    return { text: this.text, places: this.places };
  }

  #put(state: State, selection: Selection, message = ""): void {
    this.#settle(selection, message);
    this.#isSaving = true;
    this.#sheet.save(state);
    this.#isSaving = false;
    this.#known.text = this.text;
    this.#take();
  }

  /** Reads the sheet. A change that the editor did not make ends its history. */
  #take(): void {
    if (this.#isSaving) return;
    const { id, earlier, text } = this.#sheet;
    if (id !== this.#known.id) this.#settle(NONE);
    if (id !== this.#known.id || text !== this.#known.text) {
      this.#past = [];
      this.#future = [];
      this.#run = undefined;
    }
    this.#known = { id, text };
    this.diagram = joinSteps(earlier, text);
    this.#draw();
  }

  #settle(selection: Selection, message = ""): void {
    this.selection = selection;
    this.message = message;
  }

  #say(message: string): false {
    this.message = message;
    this.#draw();
    return false;
  }

  #draw(): void {
    for (const draw of this.#listeners) draw();
  }
}

export const editor = new Editor();
