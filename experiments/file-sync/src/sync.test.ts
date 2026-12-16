import { describe, expect, test } from "bun:test";
import { contentEnds, parts, sha256 } from "./chunk";
import { Folder } from "./sync";

const random = (length: number, seed: number) => {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    bytes[i] = seed >>> 24;
  }
  return bytes;
};

describe("content-defined parts", () => {
  const AVERAGE = 16 * 1024;
  const file = random(2 * 1024 * 1024, 7);

  test("cover the file in parts between a quarter and four times the average", () => {
    const cut = parts(file, contentEnds(file, AVERAGE));
    expect(cut.reduce((sum, part) => sum + part.length, 0)).toBe(file.length);
    for (const part of cut.slice(0, -1)) {
      expect(part.length).toBeGreaterThanOrEqual(AVERAGE / 4);
      expect(part.length).toBeLessThanOrEqual(AVERAGE * 4);
    }
  });

  test("keep every part but the first after a word is added at the start", () => {
    const before = new Set(parts(file, contentEnds(file, AVERAGE)).map((part) => part.hash));
    const edited = Buffer.concat([new TextEncoder().encode("hello"), file]);
    const after = parts(edited, contentEnds(edited, AVERAGE));
    const changed = after.filter((part) => !before.has(part.hash));
    expect(changed.length).toBeLessThanOrEqual(2);
    expect(after.length).toBeGreaterThan(50);
  });
});

describe("a synced folder", () => {
  const HOUR = 3600_000;
  const upload = (folder: Folder, text: string) => {
    const bytes = new TextEncoder().encode(text);
    const hash = sha256(bytes);
    for (const lacking of folder.missing([hash])) folder.putPart(lacking, bytes);
    return [hash];
  };
  const text = (folder: Folder, path: string) => new TextDecoder().decode(folder.read(path));

  test("keeps both edits made from the same version, and the log names each", () => {
    const folder = new Folder();
    folder.save("plan.xlsx", 0, upload(folder, "v1"), "Ana's laptop", 0);
    const seen = folder.changesAfter(0).at(-1)!.cursor;
    const ana = folder.save("plan.xlsx", 1, upload(folder, "Ana's edit"), "Ana's laptop", HOUR);
    const ben = folder.save("plan.xlsx", 1, upload(folder, "Ben's edit"), "Ben's laptop", HOUR);
    expect(ana).toEqual({ path: "plan.xlsx", version: 2, conflict: false });
    expect(ben).toEqual({ path: "plan (Ben's laptop).xlsx", version: 1, conflict: true });
    expect(text(folder, "plan.xlsx")).toBe("Ana's edit");
    expect(text(folder, "plan (Ben's laptop).xlsx")).toBe("Ben's edit");
    expect(folder.changesAfter(seen).map((change) => change.path)).toEqual(["plan.xlsx", "plan (Ben's laptop).xlsx"]);
  });

  test("refuses a list whose parts are not uploaded", () => {
    expect(() => new Folder().save("a.txt", 0, ["0".repeat(64)], "phone", 0)).toThrow("1 parts are not uploaded");
  });

  test("brings a deleted file back, and frees its parts only after the days to keep", () => {
    const folder = new Folder();
    folder.save("notes.txt", 0, upload(folder, "first"), "phone", 0);
    folder.save("notes.txt", 1, upload(folder, "second"), "phone", HOUR);
    folder.remove("notes.txt", 2 * HOUR);
    expect(() => folder.read("notes.txt")).toThrow("does not exist");

    const KEEP = 30 * 24 * HOUR;
    expect(folder.collect(3 * HOUR, KEEP)).toBe(0);
    folder.restore("notes.txt", HOUR, 4 * HOUR);
    expect(text(folder, "notes.txt")).toBe("second");

    expect(folder.collect(KEEP + 2 * HOUR, KEEP)).toBe("first".length);
    expect(folder.storedBytes()).toBe("second".length);
  });
});
