import type { PracticeQuestion } from "../../shared/question.ts";
import { phaseOf, stepPrompt, stepTitle, type Point, type Step } from "../../shared/steps.ts";
import type { Attempt } from "./store.ts";

// Text for the reader's own AI assistant, which knows nothing of this site.

const list = (items: string[]) => items.map((item) => `- ${item}`).join("\n");

const section = (title: string, body: string) => `## ${title}\n\n${body}`;

/** Asks the assistant to interview the reader on one step, before they see its checklist. */
export function interviewPrompt(
  question: PracticeQuestion,
  attempt: Attempt,
  index: number,
): string {
  const step = question.steps[index]!;
  const earlier = attempt.steps
    .slice(0, index)
    .map((work) => work.edges.trim())
    .filter(Boolean);
  return [
    `Interview me on one step of the system design question "${question.title}". My first answer is below. Follow the rules, and start with your first question.`,
    question.interviewer.trim().replace(/^# /, "## "),
    ...problem(question, phaseOf(step) !== "Requirements"),
    section(
      "The step",
      [stepTitle(step), stepPrompt(step), step.scenario].filter(Boolean).join("\n\n"),
    ),
    section("The checklist, for you only", checklist(step)),
    ...(earlier.length > 0 ? [section("My diagram from earlier steps", earlier.join("\n"))] : []),
    section("My first answer", answer(attempt, index)),
  ].join("\n\n");
}

/** Asks the assistant to grade the whole run. */
export function reviewPrompt(question: PracticeQuestion, attempt: Attempt): string {
  return [
    `Grade my answers to the system design interview question "${question.title}".`,
    "For each step, say which required points my answer meets and quote the words that meet them. A point counts only when my words state it. Naming a component without saying what it does does not count. Say where two of my answers contradict each other, and which of my numbers are wrong. Accept a design that differs from the model answer when it meets the point. Finish with the three gaps that would hurt me most in an interview, and ask me the question for the first one.",
    ...problem(question, true),
    ...question.steps.flatMap((step, index) => [
      section(stepTitle(step), [step.prompt, step.scenario].filter(Boolean).join("\n\n")),
      `The checklist:\n\n${checklist(step)}`,
      `My answer:\n\n${answer(attempt, index)}`,
    ]),
  ].join("\n\n");
}

function problem(question: PracticeQuestion, requirements: boolean): string[] {
  const scale = question.scale.map((each) => `${each.figure} ${each.label}`);
  const parts = [section("The question", `${question.brief}\n\n${list(scale)}`)];
  if (requirements) {
    parts.push(
      section(
        "The requirements we agreed",
        list([...question.functional, ...question.nonFunctional]),
      ),
      section("Out of scope", list(question.outOfScope)),
    );
  }
  return parts;
}

function checklist(step: Step): string {
  return step.points.map(point).join("\n");
}

function point({ required, text, ask, answer }: Point): string {
  const lines = [`- (${required ? "required" : "optional"}) ${text}`];
  if (ask) lines.push(`  Question: ${ask}`);
  lines.push(`  Model answer: ${answer}`);
  return lines.join("\n");
}

function answer(attempt: Attempt, index: number): string {
  const { text, edges, interview } = attempt.steps[index]!;
  const replies = (interview?.turns ?? []).filter((turn) => turn.reply);
  return [
    text.trim() || "(blank)",
    ...(edges.trim() ? [`My diagram for this step:\n${edges.trim()}`] : []),
    ...replies.map(({ say, reply }) => `Then I was asked: ${say}\nI said: ${reply}`),
  ].join("\n\n");
}
