import { readdirSync, readFileSync } from "node:fs";

/** Linux counts process time in hundredths of a second. */
const TICK_US = 10_000;
const PAGE_BYTES = 4096;

/** CPU time the processes have used since they started, in microseconds. */
export const cpuTimeUs = (pids: number[]) =>
  sum(pids.map((pid) => ticks(pid) * TICK_US));

/** Memory the processes hold, in bytes. */
export const memoryBytes = (pids: number[]) =>
  sum(
    pids.map(
      (pid) =>
        Number(readFileSync(`/proc/${pid}/statm`, "utf8").split(" ")[1]) *
        PAGE_BYTES,
    ),
  );

/** Memory the kernel holds for its own objects, sockets among them, in bytes. */
export function kernelBytes(): number {
  return (
    Number(/^Slab:\s+(\d+)/m.exec(readFileSync("/proc/meminfo", "utf8"))![1]) *
    1024
  );
}

/** Bytes that wait in TCP buffers, sent or received, on the whole machine. */
export function tcpBufferBytes(): number {
  const pages = /^TCP:.* mem (\d+)/m.exec(readFileSync("/proc/net/sockstat", "utf8"))![1];
  return Number(pages) * PAGE_BYTES;
}

/** A process and every process it started. */
export function family(root: number): number[] {
  const children = new Map<number, number[]>();
  for (const pid of readdirSync("/proc").map(Number).filter(Boolean)) {
    const parent = Number(stat(pid)?.[1]);
    children.set(parent, [...(children.get(parent) ?? []), pid]);
  }
  const collect = (pid: number): number[] => [
    pid,
    ...(children.get(pid) ?? []).flatMap(collect),
  ];
  return collect(root);
}

/** Linux adds the time of an ended child to its parent, so a closed database connection still counts. */
function ticks(pid: number): number {
  const fields = stat(pid);
  return fields ? sum(fields.slice(11, 15).map(Number)) : 0;
}

/** The fields of /proc/PID/stat after the name, or null when the process has ended. */
function stat(pid: number): string[] | null {
  try {
    const line = readFileSync(`/proc/${pid}/stat`, "utf8");
    return line.slice(line.lastIndexOf(")") + 2).split(" ");
  } catch {
    return null;
  }
}

const sum = (numbers: number[]) =>
  numbers.reduce((total, number) => total + number, 0);
