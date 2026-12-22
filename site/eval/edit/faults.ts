import type { EditCase } from "./cases.ts";

/** The lines that a case wants and the diagram lacks, and the other way round. */
export function faultsOf({ lines }: EditCase, text: string): string[] {
  const left = text.split("\n").filter(Boolean);
  const missing = lines.filter((pattern) => {
    const at = left.findIndex((line) => new RegExp(`^${pattern}$`, "i").test(line));
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  return [...missing.map((line) => `missing: ${line}`), ...left.map((line) => `extra: ${line}`)];
}
