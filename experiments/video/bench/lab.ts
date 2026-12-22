import { physicalCores, pinned, shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { Servers } from "@lab/bench-kit/servers";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { Link } from "../src/trace";
import { FFMPEG, FILM_SECONDS, LADDER, RTT_MS, SEGMENT_SECONDS, TRACES } from "./settings";

const FILM = "https://download.blender.org/demo/movies/ToS/tears_of_steel_1080p.mov.zip";
const TRACE_SITE = "http://skuld.cs.umass.edu/traces/mmsys/2013/pathbandwidth";
const ROUTES = [
  "bus.ljansbakken-oslo",
  "car.aarnes-elverum",
  "car.oslo-grimstad",
  "car.snaroya-smestad",
  "ferry.nesoddtangen-oslo",
  "metro.kalbakken-jernbanetorget",
  "train.oslo-vestby",
  "train.vestby-oslo",
  "tram.jernbanetorget-ljabru",
  "tram.jernbanetorget-universitetssykehuset",
  "tram.ljabru-jernbanetorget",
];
const AGENT = { "user-agent": "lab-bench/1.0" };

/** One trip's log: how many bytes arrived in each step, and how long the step took. */
export interface Trace {
  name: string;
  steps: { ms: number; bytes: number }[];
}

export interface Rung {
  name: string;
  kbps: number;
  /** The size of each piece, in bytes. */
  pieces: number[];
}

export interface Timed {
  seconds: number;
  cpuSeconds: number;
}

export class Lab {
  private postgresServer?: PostgresServer;
  private rungs?: { rungs: Rung[]; encodeSeconds: Record<string, Timed> };

  private constructor(
    readonly directory: string,
    readonly cpus: Shares,
    /** Each physical core, as the list of its CPUs. */
    readonly cores: number[][],
    readonly film: string,
    readonly traces: Trace[],
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const film = await fetchFilm(directory);
    const traces = await fetchTraces(`${directory}/traces`);
    // This process plays the players and the uploader.
    const cpus = shares();
    Bun.spawnSync(["taskset", "-acp", cpus.load.join(","), String(process.pid)]);
    return new Lab(directory, cpus, physicalCores(), film, TRACES ? hardest(traces, TRACES) : traces);
  }

  get allCpus(): number[] {
    return this.cores.flat();
  }

  /** The film's server on the app CPUs, with the trips it plays and the ladder it serves. */
  async server(port: number): Promise<Servers> {
    const trips = `${this.directory}/trips.json`;
    await Bun.write(trips, JSON.stringify(this.traces.map(({ steps }) => steps)));
    return Servers.start({
      main: new URL("../src/server.ts", import.meta.url),
      processes: 1,
      cpus: this.cpus.app,
      settings: { port, ladder: `${this.directory}/ladder`, uploads: `${this.directory}/uploads`, trips, rttMs: RTT_MS },
    });
  }

  /** Runs ffmpeg on these CPUs over the first FILM_SECONDS of the film. */
  async ffmpeg(cpus: number[], input: string[], output: string[]): Promise<Timed> {
    const command = pinned(cpus, [FFMPEG, "-nostdin", "-loglevel", "error", "-y", ...input, "-i", this.film, ...output]);
    const started = performance.now();
    const child = Bun.spawn(command, { stdout: "ignore", stderr: "pipe" });
    const [code, error] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    if (code !== 0) throw new Error(`ffmpeg failed: ${error}`);
    const usage = child.resourceUsage()!;
    return {
      seconds: round((performance.now() - started) / 1000),
      cpuSeconds: round(Number(usage.cpuTime.user + usage.cpuTime.system) / 1e6),
    };
  }

  /** The film in every rung of the ladder, cut into the player's pieces. Made once. */
  async ladder() {
    if (this.rungs) return this.rungs;
    const encodeSeconds: Record<string, Timed> = {};
    const rungs: Rung[] = [];
    const keyframe = String(SEGMENT_SECONDS * 24);
    for (const { name, width, kbps } of LADDER) {
      const folder = `${this.directory}/ladder/${name}`;
      rmSync(folder, { recursive: true, force: true });
      mkdirSync(folder, { recursive: true });
      encodeSeconds[name] = await this.ffmpeg(
        this.allCpus,
        ["-t", String(FILM_SECONDS)],
        [
          ...["-an", "-vf", `scale=${width}:-2`, "-c:v", "libx264", "-preset", "fast"],
          ...["-b:v", `${kbps}k`, "-maxrate", `${Math.round(kbps * 1.07)}k`, "-bufsize", `${kbps * 2}k`],
          // A key frame starts every piece, so each piece plays on its own.
          ...["-g", keyframe, "-keyint_min", keyframe, "-sc_threshold", "0"],
          ...["-f", "segment", "-segment_time", String(SEGMENT_SECONDS), "-segment_format", "mpegts"],
          `${folder}/%04d.ts`,
        ],
      );
      const files = readdirSync(folder).sort();
      rungs.push({ name, kbps, pieces: files.map((file) => statSync(`${folder}/${file}`).size) });
    }
    this.rungs = { rungs, encodeSeconds };
    return this.rungs;
  }

  /** Started the first time a run asks, so the runs without a database need no Postgres. */
  async postgres(): Promise<PostgresServer> {
    this.postgresServer ??= await PostgresServer.start({
      directory: `${this.directory}/postgres`,
      cpus: this.cpus.postgres,
      config: { shared_buffers: "1GB", max_connections: 200 },
    });
    return this.postgresServer;
  }

  async close(): Promise<void> {
    await this.postgresServer?.stop();
  }
}

async function fetchFilm(directory: string): Promise<string> {
  const folder = `${directory}/film`;
  const found = () => (existsSync(folder) ? readdirSync(folder).find((name) => name.endsWith(".mov")) : undefined);
  if (!found()) {
    const zip = `${directory}/film.zip`;
    if (!existsSync(zip)) await download(FILM, zip);
    mkdirSync(folder, { recursive: true });
    const unzip = Bun.spawnSync(["unzip", "-o", "-j", "-q", zip, "*.mov", "-d", folder]);
    if (unzip.exitCode !== 0) throw new Error(`unzip failed: ${unzip.stderr}`);
  }
  return `${folder}/${found()}`;
}

/** Every trip of the Telenor 3G logs, downloaded once. */
async function fetchTraces(folder: string): Promise<Trace[]> {
  const traces: Trace[] = [];
  for (const route of ROUTES) {
    mkdirSync(`${folder}/${route}`, { recursive: true });
    let files = readdirSync(`${folder}/${route}`);
    if (!files.length) {
      const listing = await (await fetch(`${TRACE_SITE}/${route}/`, { headers: AGENT })).text();
      const names = [...new Set(listing.match(/report\.[\w-]+\.log/g) ?? [])];
      for (const name of names) await download(`${TRACE_SITE}/${route}/${name}`, `${folder}/${route}/${name}`);
      files = names;
    }
    for (const file of files.sort()) {
      const text = await Bun.file(`${folder}/${route}/${file}`).text();
      traces.push({ name: `${route}/${file.slice(7, -4)}`, steps: parseTrace(text) });
    }
  }
  return traces;
}

/**
 * The count trips a full pass finds hardest: in turn, the one with the longest
 * stretch that carried nothing and the slowest one, so a short pass meets both.
 */
function hardest(traces: Trace[], count: number): Trace[] {
  const dead = ({ steps }: Trace) => {
    let longest = 0;
    let stretch = 0;
    for (const { ms, bytes } of steps) {
      stretch = bytes ? 0 : stretch + ms;
      longest = Math.max(longest, stretch);
    }
    return longest;
  };
  const longestDead = traces.toSorted((a, b) => dead(b) - dead(a));
  const slowest = traces.toSorted((a, b) => new Link(a.steps).meanKbps - new Link(b.steps).meanKbps);
  const picked = new Set<Trace>();
  for (let i = 0; picked.size < Math.min(count, traces.length); i++) {
    picked.add(longestDead[i]!);
    if (picked.size < count) picked.add(slowest[i]!);
  }
  return [...picked];
}

/** Each line: unix time, milliseconds, latitude, longitude, bytes since the last line, ms since the last line. */
function parseTrace(text: string) {
  return text
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter((fields) => fields.length >= 6 && fields[5]! > 0)
    .map((fields) => ({ bytes: fields[4]!, ms: fields[5]! }));
}

async function download(url: string, file: string): Promise<void> {
  const response = await fetch(url, { headers: AGENT });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  await Bun.write(`${file}.part`, response);
  Bun.spawnSync(["mv", `${file}.part`, file]);
}

export const round = (n: number, places = 2) => Number(n.toFixed(places));
