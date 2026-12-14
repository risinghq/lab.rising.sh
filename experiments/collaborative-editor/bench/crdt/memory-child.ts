import { heapStats } from "bun:jsc";
import { AUTHORS, type Kind, KINDS } from "./copies";

// Garbage that one reading still counts and the next does not can weigh more
// than one copy. It is small beside twenty.
const COPIES = 20;

const Copy = KINDS[process.argv[2] as Kind];
const state = await Bun.stdin.bytes();
// Brings in the code, and what it keeps for itself.
new Copy(AUTHORS[2]).edit(["a"]);

const before = used();
const copies = Array.from({ length: COPIES }, () => {
  const copy = new Copy(AUTHORS[1]);
  copy.receive(state.slice());
  return copy;
});
const after = used();
console.log(Math.round((after - before) / COPIES));

// Read last, so that the copies are still in use when the heap is measured.
if (copies.some((copy) => !copy.text())) throw new Error("A copy is empty");

function used(): number {
  Bun.gc(true);
  const { heapSize, extraMemorySize } = heapStats();
  return heapSize + extraMemorySize;
}
