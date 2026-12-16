/** CPython's source releases, one bug fix release after another. Each is one real edit of a folder. */
export const RELEASES = (Bun.env.RELEASES ?? "3.12.0,3.12.1,3.12.2,3.12.3,3.12.4,3.12.5,3.12.6,3.12.7,3.12.8").split(",");
export const releaseUrl = (version: string) => `https://www.python.org/ftp/python/${version}/Python-${version}.tar.xz`;

const KB = 1024;
const MB = 1024 * KB;

/** A way to cut a file into parts. `size` is the part size, or the average one for content cuts. */
export type Chunker = { name: string; cut: "whole" | "fixed" | "content"; size: number };

/** The ways the shift and release tests compare. 4 MB is the size Dropbox's blocks have. */
export const CHUNKERS: Chunker[] = [
  { name: "whole file", cut: "whole", size: 0 },
  { name: "fixed 4 MB", cut: "fixed", size: 4 * MB },
  { name: "fixed 64 KB", cut: "fixed", size: 64 * KB },
  { name: "content 4 MB", cut: "content", size: 4 * MB },
  { name: "content 64 KB", cut: "content", size: 64 * KB },
];

/** Average part sizes for the size test. */
export const AVERAGES = [16 * KB, 64 * KB, 256 * KB, 1 * MB, 4 * MB];

/** A part's entry in a file's list: a SHA-256 of 32 bytes and a length of 8. */
export const LIST_ENTRY_BYTES = 40;

/** The edits of the shift test, each a few bytes. */
export const EDIT = "hello";

export const TRIES = 5;
