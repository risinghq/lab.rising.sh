import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stepTitle, type Step } from "../../shared/steps.ts";
import { CASES } from "./cases.ts";
import { PRODUCT_CASES } from "./product-cases.ts";

const QUESTIONS = join(import.meta.dir, "../../../skills/system-design/references/questions");

function pointsOf(question: string, title: string): string[] {
  const file = readFileSync(join(QUESTIONS, `${question}.md`), "utf8");
  const { steps } = Bun.YAML.parse(file.split(/^---$/m)[1]!) as { steps: Step[] };
  return steps.find((step) => stepTitle(step) === title)?.points.map((point) => point.id) ?? [];
}

// The eval itself is paid and runs by hand, so a renamed step would go unseen.
test("every eval case names a step and points that exist", () => {
  for (const { name, question, step, met, unmet } of [...CASES, ...PRODUCT_CASES]) {
    const points = pointsOf(question, step);
    const unknown = [...met, ...unmet].filter((id) => !points.includes(id));
    expect({ name, found: points.length > 0, unknown }).toEqual({ name, found: true, unknown: [] });
  }
});
