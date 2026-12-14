import { open, readdir } from "node:fs/promises";

const CHUNK_BYTES = 8 * 2 ** 20;

/**
 * Reads every file of a directory once, so that Linux holds them in memory.
 * A search on files that are still on disk waits for one small read after
 * another, and its process answers nobody else while it waits.
 */
export async function readIntoMemory(directory: string): Promise<void> {
  const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
  for (const name of await readdir(directory)) {
    const file = await open(`${directory}/${name}`);
    try {
      while ((await file.read(chunk, 0, chunk.length)).bytesRead > 0);
    } finally {
      await file.close();
    }
  }
}
