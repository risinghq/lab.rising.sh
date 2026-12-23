import { defineCollection, reference } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

// Each experiment is a folder in experiments/, and its README.md is the page.
// The README stays the folder's own document so GitHub renders it too.
const experiments = defineCollection({
  loader: glob({
    base: "../experiments",
    pattern: "*/README.{md,mdx}",
    generateId: ({ entry }) => entry.split("/")[0],
  }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    // Who set the challenge, when it is not a question of this site.
    source: z.url().optional(),
    started: z.coerce.date(),
    status: z.enum(["designing", "building", "measured", "graded", "done"]),
    // The question it builds an answer to.
    question: reference("questions"),
    lesson: z.string().optional(),
  }),
});

// Concepts live inside the system-design skill, so an agent that installs the
// skill reads the same pages the site renders.
const concepts = defineCollection({
  loader: glob({
    base: "../skills/system-design/references/concepts",
    pattern: "*.md",
  }),
  schema: z.object({
    title: z.string(),
    // The group on /concepts/ that lists it.
    family: z.enum(["reads", "counting", "writes", "load", "writers", "storage", "interfaces"]),
    summary: z.string(),
    // The lesson that shows it best, when that is not the first one to use it.
    lesson: z.string().optional(),
  }),
});

// A lesson is a skill's worked example. The site renders each h2 as a step
// (src/markdown/steps.ts).
const lessons = defineCollection({
  loader: glob({
    base: "../skills/system-design/references/lessons",
    pattern: "*.md",
  }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
  }),
});

// More deep dives for the lesson with the same file name.
const further = defineCollection({
  loader: glob({
    base: "../skills/system-design/references/further",
    pattern: "*.md",
  }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
  }),
});

// The design an agent wrote blind for an experiment, rendered beside it.
const designs = defineCollection({
  loader: glob({
    base: "../experiments",
    pattern: "*/agent-design.md",
    generateId: ({ entry }) => entry.split("/")[0],
  }),
});

// An interview question to practise. The frontmatter is the brief and the
// rubric; the body is the example design, shown after an attempt.
const point = z
  .object({
    id: z.string(),
    required: z.boolean(),
    text: z.string(),
    ask: z.string().optional(),
    answer: z.string(),
    concept: z.string().optional(),
  })
  .refine((each) => !each.required || each.ask, {
    error: "A required point needs `ask`, the interviewer's question for it.",
  });

const step = z.object({
  kind: z.enum(["functional", "non-functional", "entities", "api", "design", "deep-dive"]),
  title: z.string().optional(),
  minutes: z.number().positive(),
  prompt: z.string(),
  scenario: z.string().optional(),
  points: z.array(point).min(1),
});

const questions = defineCollection({
  loader: glob({
    base: "../skills/system-design/references/questions",
    pattern: "*.md",
  }),
  schema: z.object({
    title: z.string(),
    level: z.enum(["foundation", "intermediate", "advanced"]),
    summary: z.string(),
    brief: z.string(),
    scale: z.array(z.object({ figure: z.string(), label: z.string() })),
    functional: z.array(z.string()),
    nonFunctional: z.array(z.string()),
    outOfScope: z.array(z.string()),
    concepts: z.array(z.string()),
    // The lesson it practises. SKILL.md's lesson list orders both.
    lesson: z.string(),
    steps: z.array(step),
  }),
});

// The skill's own SKILL.md is the method page on the site.
const method = defineCollection({
  loader: glob({
    base: "../skills/system-design",
    pattern: "SKILL.md",
    generateId: () => "system-design",
  }),
  schema: z.object({ name: z.string(), description: z.string() }),
});

const option = z.object({ text: z.string(), right: z.boolean().default(false), why: z.string() });

// A quiz with the file name of a lesson drills that lesson. Any other quiz names
// its own topic.
const quizzes = defineCollection({
  loader: glob({ base: "../skills/system-design/references/quizzes", pattern: "*.md" }),
  schema: z.object({
    topic: z
      .object({
        title: z.string(),
        summary: z.string(),
        // Its place among the topics on /problems/.
        order: z.number(),
      })
      .optional(),
    concepts: z.array(reference("concepts")).default([]),
    sources: z.array(z.object({ title: z.string(), url: z.url() })).default([]),
    questions: z
      .array(
        z.object({
          id: z.string(),
          ask: z.string(),
          options: z
            .array(option)
            .min(3)
            .refine((options) => options.filter(({ right }) => right).length === 1, {
              message: "Exactly one option is right.",
            }),
        }),
      )
      .min(1),
  }),
});

const statement = z
  .object({
    id: z.string(),
    text: z.string(),
    // What breaks, and what to do instead.
    fault: z.string().optional(),
    fix: z.string().optional(),
    // Why a sound sentence holds.
    fine: z.string().optional(),
  })
  .refine(({ fault, fix, fine }) => (fine ? !fault && !fix : fault && fix), {
    error: "A statement has either `fine`, or `fault` and `fix`.",
  });

// A written design with faults in it. The body is the advice shown after the check.
const reviews = defineCollection({
  loader: glob({ base: "../skills/system-design/references/reviews", pattern: "*.md" }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    order: z.number(),
    brief: z.string(),
    scale: z.array(z.object({ figure: z.string(), label: z.string() })),
    concepts: z.array(reference("concepts")),
    questions: z.array(reference("questions")),
    sections: z.array(z.object({ title: z.string(), statements: z.array(statement).min(1) })),
  }),
});

// A route through some of the problems, a day at a time.
const plans = defineCollection({
  loader: glob({ base: "../skills/system-design/references/plans", pattern: "*.md" }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    days: z
      .array(
        z.object({
          problem: reference("questions"),
          first: z.enum(["lesson", "practice"]),
          why: z.string(),
        }),
      )
      .min(1),
  }),
});

// What to know before the first lesson.
const primers = defineCollection({
  loader: glob({ base: "../skills/system-design/references/primers", pattern: "*.md" }),
  schema: z.object({ title: z.string(), summary: z.string() }),
});

export const collections = {
  experiments,
  concepts,
  lessons,
  further,
  designs,
  questions,
  quizzes,
  reviews,
  method,
  plans,
  primers,
};
