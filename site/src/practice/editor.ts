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
import { LIMITS } from "../../shared/interview.ts";
import type { Places } from "./layout.ts";
import { session } from "./session.ts";

/** What the reader has in hand on the canvas. */
export type Selection =
  | { kind: "none" }
  | { kind: "arrow"; line: number }
  | { kind: "part"; key: string }
  | { kind: "connecting"; from: string };

const NONE: Selection = { kind: "none" };

/**
 * The diagram of the open step and what is selected in it. The drawing, its
 * tools and its text share this one, so none of them knows the others.
 */
class Editor {
  diagram: Diagram = { nodes: [], edges: [] };
  selection: Selection = NONE;
  /** What the last action did, or why it did nothing. */
  message = "";
  /** Takes back the last removal. Absent after any other action. */
  undo?: () => void;
  #listeners: (() => void)[] = [];
  #view = session.view;

  constructor() {
    session.subscribe(() => {
      const { view, attempt } = session;
      if (view !== this.#view) {
        this.#view = view;
        this.#settle(NONE);
      }
      const texts = attempt.steps.map((work) => work.edges);
      this.diagram =
        view === "results" ? joinSteps(texts, "") : joinSteps(texts.slice(0, view), texts[view]!);
      this.#draw();
    });
  }

  subscribe(draw: () => void): void {
    this.#listeners.push(draw);
    draw();
  }

  get isOpen(): boolean {
    return session.view !== "results";
  }

  /** The diagram text of the open step. */
  get text(): string {
    return session.view === "results" ? "" : session.attempt.steps[session.view]!.edges;
  }

  get places(): Places | undefined {
    return session.attempt.places;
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
    this.#write(text, NONE);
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
    const { text } = this;
    const said = edges.length === 1 ? "Added 1 arrow." : `Added ${edges.length} arrows.`;
    if (!this.#write(connect(text, ...edges), NONE, said)) return false;
    this.undo = () => this.#write(text, NONE);
    this.#draw();
    return true;
  }

  relabel(label: string): void {
    const { selection } = this;
    if (selection.kind === "arrow")
      this.#write(relabel(this.text, selection.line, label), selection);
  }

  rename(name: string): void {
    const { selection } = this;
    if (selection.kind !== "part") return;
    const key = keyOf(name);
    if (!key || name === this.nameOf(selection.key)) return;
    if (key !== selection.key && this.#has(key)) {
      this.#say(`${this.nameOf(key)} is already in the diagram.`);
      return;
    }
    const { places } = this;
    if (places?.[selection.key]) session.place({ ...places, [key]: places[selection.key]! });
    this.#write(rename(this.text, selection.key, name), { kind: "part", key });
  }

  remove(): void {
    const { selection, text } = this;
    const arrow = this.selectedArrow;
    if (arrow) {
      const said = `Removed the arrow from ${this.nameOf(arrow.from)} to ${this.nameOf(arrow.to)}.`;
      this.#write(removeEdge(text, arrow.line!), NONE, said);
    } else if (selection.kind === "part") {
      const name = this.nameOf(selection.key);
      if (!this.owns(selection.key)) {
        this.#say(`An earlier step added ${name}. Remove it there.`);
        return;
      }
      this.#write(removePart(text, selection.key), NONE, `Removed ${name}.`);
    } else return;
    this.undo = () => this.#write(text, NONE);
    this.#draw();
  }

  /** True when the open step added the component. */
  owns(key: string): boolean {
    return this.diagram.nodes.some((node) => node.key === key && node.current);
  }

  move(places: Places): void {
    session.place(places);
  }

  tidy(): void {
    session.place(undefined);
  }

  #has(key: string): boolean {
    return this.diagram.nodes.some((node) => node.key === key);
  }

  #write(text: string, selection: Selection, message = ""): boolean {
    if (!this.isOpen) return false;
    if (text.length > LIMITS.edges) {
      return this.#say(`A step holds at most ${LIMITS.edges} characters of diagram.`);
    }
    this.#settle(selection, message);
    session.update(session.view as number, { edges: text });
    return true;
  }

  #settle(selection: Selection, message = ""): void {
    this.selection = selection;
    this.message = message;
    this.undo = undefined;
  }

  #say(message: string): false {
    this.message = message;
    this.undo = undefined;
    this.#draw();
    return false;
  }

  #draw(): void {
    for (const draw of this.#listeners) draw();
  }
}

export const editor = new Editor();
