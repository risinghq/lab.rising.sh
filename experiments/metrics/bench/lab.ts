import { existsSync, mkdirSync, renameSync } from "node:fs";
import { CALL_GRAPH, CALL_ROWS, MACHINE_ROWS, MACHINE_USAGE } from "./settings";

/** The columns of a machine reading after the machine and the time, in file order. */
export const METRICS = ["cpu", "mem", "mem_gps", "mkpi", "net_in", "net_out", "disk_io"] as const;

/**
 * The server in Beijing sometimes stops sending in the middle of a file, so curl gives up after a
 * minute below 1 kB/s. A download is whole when curl and tar both ended well, or when head got
 * every row it asked for: closing the pipe early then makes curl and tar fail on purpose.
 */
const DOWNLOAD = `curl -s --fail --speed-limit 1024 --speed-time 60 -A lab-bench/1.0 "$0" | tar xzO | head -n "$1" > "$2"
codes=("\${PIPESTATUS[@]}")
[ "\${codes[0]}\${codes[1]}" = 00 ] || [ "$(wc -l < "$2")" -ge "$1" ]`;
const DOWNLOAD_ATTEMPTS = 3;

/** One machine's readings of one metric, in time order. */
export interface Series {
  machine: string;
  metric: (typeof METRICS)[number];
  times: number[];
  values: number[];
}

/** Calls as columns of numbers. Names are numbered in `names`. */
export interface Calls {
  names: string[];
  caller: Int32Array;
  service: Int32Array;
  pod: Int32Array;
  kind: Int32Array;
  trace: Int32Array;
  ms: Float32Array;
  length: number;
}

export class Lab {
  private series?: Series[];
  private calls?: Calls;

  constructor(readonly directory: string) {
    mkdirSync(directory, { recursive: true });
  }

  async machines(): Promise<Series[]> {
    if (this.series) return this.series;
    const file = await this.download(MACHINE_USAGE, `machine_usage.${MACHINE_ROWS}.csv`, MACHINE_ROWS);
    const byKey = new Map<string, Series>();
    for await (const line of lines(file)) {
      const cells = line.split(",");
      const machine = cells[0]!;
      const time = Number(cells[1]);
      METRICS.forEach((metric, i) => {
        const cell = cells[i + 2];
        if (!cell) return;
        const key = `${machine} ${metric}`;
        let series = byKey.get(key);
        if (!series) byKey.set(key, (series = { machine, metric, times: [], values: [] }));
        series.times.push(time);
        series.values.push(Number(cell));
      });
    }
    this.series = [...byKey.values()].map(inTimeOrder);
    return this.series;
  }

  async callGraph(): Promise<Calls> {
    if (this.calls) return this.calls;
    const file = await this.download(CALL_GRAPH, `CallGraph_0.${CALL_ROWS}.csv`, CALL_ROWS + 1);
    const ids = new Map<string, number>();
    const names: string[] = [];
    const id = (name: string) => {
      let n = ids.get(name);
      if (n === undefined) ids.set(name, (n = names.push(name) - 1));
      return n;
    };
    const columns = { caller: [] as number[], service: [] as number[], pod: [] as number[], kind: [] as number[], trace: [] as number[], ms: [] as number[] };
    let header = true;
    for await (const line of lines(file)) {
      if (header) {
        header = false;
        continue;
      }
      // timestamp,traceid,service,rpc_id,rpctype,um,uminstanceid,interface,dm,dminstanceid,rt
      const cells = line.split(",");
      if (cells.length !== 11) continue;
      const ms = Number(cells[10]);
      if (!Number.isFinite(ms) || ms < 0) continue;
      columns.caller.push(id(cells[5]!));
      columns.service.push(id(cells[8]!));
      columns.pod.push(id(cells[9]!));
      columns.kind.push(id(cells[4]!));
      columns.trace.push(id(cells[1]!));
      columns.ms.push(ms);
    }
    this.calls = {
      names,
      caller: Int32Array.from(columns.caller),
      service: Int32Array.from(columns.service),
      pod: Int32Array.from(columns.pod),
      kind: Int32Array.from(columns.kind),
      trace: Int32Array.from(columns.trace),
      ms: Float32Array.from(columns.ms),
      length: columns.ms.length,
    };
    return this.calls;
  }

  /** The first rows of a gzipped tar of one CSV, kept so a second run reads them from disk. */
  private async download(url: string, name: string, rows: number): Promise<string> {
    const file = `${this.directory}/${name}`;
    if (existsSync(file)) return file;
    for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt++) {
      console.log(`downloading ${rows} rows of ${url}, attempt ${attempt}`);
      const pipe = Bun.spawn(["bash", "-c", DOWNLOAD, url, String(rows), `${file}.part`], {
        stdout: "inherit",
        stderr: "inherit",
      });
      if ((await pipe.exited) === 0) {
        renameSync(`${file}.part`, file);
        return file;
      }
    }
    throw new Error(`${url} stopped short ${DOWNLOAD_ATTEMPTS} times`);
  }
}

const inTimeOrder = (s: Series): Series => {
  const order = s.times.map((_, i) => i).sort((a, b) => s.times[a]! - s.times[b]!);
  return { ...s, times: order.map((i) => s.times[i]!), values: order.map((i) => s.values[i]!) };
};

async function* lines(file: string): AsyncGenerator<string> {
  let rest = "";
  for await (const text of Bun.file(file).stream().pipeThrough(new TextDecoderStream())) {
    const parts = (rest + text).split("\n");
    rest = parts.pop()!;
    for (const line of parts) if (line) yield line;
  }
  if (rest) yield rest;
}
