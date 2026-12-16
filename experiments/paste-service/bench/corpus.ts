import { seeded } from "@lab/bench-kit/random";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const BYTES = Number(Bun.env.CORPUS_BYTES ?? 64 * 2 ** 20);
const KINDS = /\.(ts|js|mjs|md|json)$/;

/**
 * Text to cut pastes from: source files and docs from the installed packages,
 * which is what people paste most. Every character is one byte.
 */
export function corpus(root: string): string {
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && KINDS.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  const random = seeded(7);
  for (let i = files.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [files[i], files[j]] = [files[j]!, files[i]!];
  }
  const parts: string[] = [];
  let length = 0;
  for (const file of files) {
    if (length >= BYTES) break;
    const text = readFileSync(file, "latin1").replace(/[^\x09\x0a\x20-\x7e]/g, "?");
    parts.push(text);
    length += text.length;
  }
  return parts.join("\n").slice(0, BYTES);
}
