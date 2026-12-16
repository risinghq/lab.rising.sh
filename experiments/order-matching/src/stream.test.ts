import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { loadStream, saveStream, streamOf, type Stream } from "./stream";

test("a saved stream with an odd count reads back the same", async () => {
  const count = 3;
  const ids = 5;
  const stream: Stream = {
    symbol: "ODD",
    count,
    ids,
    kind: Int32Array.of(0, 1, 2),
    id: Int32Array.of(1, -1, 1),
    buys: Int32Array.of(1, 0, 1),
    price: Int32Array.of(100, 99, 100),
    shares: Int32Array.of(10, 5, 2 ** 31 - 1),
    time: Float64Array.of(1.5, 2.5, 3.5),
    deletedAt: Float64Array.of(NaN, 3.5, NaN, NaN, NaN),
  };
  const path = `${mkdtempSync(`${tmpdir()}/stream-`)}/ODD`;
  await saveStream(path, stream);
  const read = streamOf(await loadStream(path));
  // The read columns sit on shared memory, so compare their values, not their buffers.
  const plain = (s: Stream) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, ArrayBuffer.isView(v) ? Array.from(v as Float64Array) : v]));
  expect(plain(read)).toEqual(plain(stream));
});
