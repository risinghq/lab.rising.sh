import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isFailed, measure } from "./sittings";

const tempFile = () => pathToFileURL(join(mkdtempSync(join(tmpdir(), "sittings-")), "results.json"));
const read = async (file: URL) => (await Bun.file(file).json()) as { sittings: Record<string, unknown>[] };

test("a run that throws is saved with its error, the others still run, and the call fails at the end", async () => {
  const file = tempFile();
  const done: string[] = [];
  const runs = {
    first: async () => (done.push("first"), 1),
    broken: async () => {
      throw new Error("the link went away");
    },
    last: async () => (done.push("last"), 3),
  };
  const call = measure({ lab: {}, runs, only: [], sittings: 2, file, resume: false });
  await expect(call).rejects.toThrow("sitting 1: broken, sitting 2: broken");
  expect(done).toEqual(["first", "last", "first", "last"]);
  const { sittings } = await read(file);
  expect(sittings).toHaveLength(2);
  expect(sittings[1]!.last).toBe(3);
  expect(isFailed(sittings[0]!.broken)).toBe(true);
  expect((sittings[0]!.broken as { error: string }).error).toContain("the link went away");
});

test("resume keeps finished runs and does again only the ones that failed or are missing", async () => {
  const file = tempFile();
  let healed = false;
  const counts = { kept: 0, flaky: 0 };
  const runs = {
    kept: async () => ++counts.kept,
    flaky: async () => {
      counts.flaky++;
      if (!healed) throw new Error("not yet");
      return "fixed";
    },
  };
  await expect(measure({ lab: {}, runs, only: [], sittings: 1, file, resume: false })).rejects.toThrow();
  healed = true;
  await measure({ lab: {}, runs, only: [], sittings: 2, file, resume: true });
  expect(counts).toEqual({ kept: 2, flaky: 3 });
  const { sittings } = await read(file);
  expect(sittings.map((sitting) => [sitting.kept, sitting.flaky])).toEqual([
    [1, "fixed"],
    [2, "fixed"],
  ]);
});

test("resume does a named run again and keeps the others", async () => {
  const file = tempFile();
  const counts = { kept: 0, named: 0 };
  const runs = { kept: async () => ++counts.kept, named: async () => ++counts.named };
  await measure({ lab: {}, runs, only: [], sittings: 1, file, resume: false });
  await measure({ lab: {}, runs, only: ["named"], sittings: 1, file, resume: true });
  expect(counts).toEqual({ kept: 1, named: 2 });
  const { sittings } = await read(file);
  expect(sittings).toEqual([{ kept: 1, named: 2 }]);
});

test("resume refuses a file from another machine", async () => {
  const file = tempFile();
  await Bun.write(file, JSON.stringify({ machine: { cpu: "Another CPU", cpus: 1, memoryGb: 1 }, sittings: [{}] }));
  const call = measure({ lab: {}, runs: { one: async () => 1 }, only: [], sittings: 1, file, resume: true });
  await expect(call).rejects.toThrow("not this machine");
});
