import { Servers } from "@lab/bench-kit/servers";
import { cpuTimeUs, family, memoryBytes } from "@lab/bench-kit/usage";
import { DRIVERS, MAP, SECONDS, SEND_EVERY_MS, type Lab } from "../lab";
import { pace, until } from "../pace";
import { Phones } from "../phones";
import type { MapSettings } from "../run-map";

const MAPS = 2;
const FIRST_PORT = 17_401;
/** 100 rides a second for 300,000 drivers. */
const RIDES_A_SECOND = Math.max(1, Math.round(DRIVERS / 3000));
const RUN_SECONDS = 60;
const KILL_EACH_MS = 3000;

/** Two map processes that hear every position, and nobody dies. */
export async function whole(lab: Lab) {
  const town = await Town.start(lab, { timersInTheServer: false });
  try {
    await Bun.sleep(SEND_EVERY_MS * 2);
    const quietFrom = cpuTimeUs(town.pids);
    await Bun.sleep(10_000);
    const positionUs = (cpuTimeUs(town.pids) - quietFrom) / ((DRIVERS / SEND_EVERY_MS) * 10_000 * MAPS);
    const mapsFrom = cpuTimeUs(town.pids);
    const postgresFrom = cpuTimeUs(family(lab.postgres.pid));
    await town.ask(RUN_SECONDS);
    const seconds = { maps: cpuTimeUs(town.pids) - mapsFrom, postgres: cpuTimeUs(family(lab.postgres.pid)) - postgresFrom };
    const ended = await town.end();
    return {
      positionsASecond: DRIVERS / (SEND_EVERY_MS / 1000),
      ridesASecond: RIDES_A_SECOND,
      cpuUsAPosition: positionUs,
      mapsCpuUsARide: seconds.maps / (RUN_SECONDS * RIDES_A_SECOND),
      postgresCpuUsARide: seconds.postgres / (RUN_SECONDS * RIDES_A_SECOND),
      memoryMbAMap: Math.round(memoryBytes(town.pids) / MAPS / 1e6),
      ...ended,
    };
  } finally {
    await town.stop();
  }
}

/** The same, while somebody kills a map process every three seconds. */
export async function killed(lab: Lab) {
  const results: Record<string, object> = {};
  for (const [name, timersInTheServer] of [["the end is in the row", false], ["the end is a timer in the server", true]] as const) {
    const town = await Town.start(lab, { timersInTheServer });
    try {
      await Bun.sleep(SEND_EVERY_MS * 2);
      let going = true;
      const asking = town.ask(RUN_SECONDS).finally(() => (going = false));
      let kills = 0;
      while (going) {
        await Bun.sleep(KILL_EACH_MS);
        await town.kill(kills++ % MAPS);
      }
      await asking;
      results[name] = { kills, ...(await town.end()) };
    } finally {
      await town.stop();
    }
  }
  return results;
}

class Town {
  private readonly phones: Phones;
  private readonly maps: Servers[] = [];

  private constructor(
    private readonly lab: Lab,
    private readonly timersInTheServer: boolean,
  ) {
    this.phones = new Phones(lab);
  }

  static async start(lab: Lab, { timersInTheServer }: { timersInTheServer: boolean }): Promise<Town> {
    await lab.clear();
    const town = new Town(lab, timersInTheServer);
    for (let map = 0; map < MAPS; map++) await town.startMap(map);
    return town;
  }

  get pids(): number[] {
    return this.maps.flatMap(({ pids }) => pids);
  }

  ask(seconds: number): Promise<void> {
    return pace(RIDES_A_SECOND, seconds, (rider) => this.phones.ask(rider));
  }

  async kill(map: number): Promise<void> {
    await this.maps[map]!.stop();
    await this.startMap(map);
  }

  /** Waits for the last rides. One that nobody looks at again is stuck. */
  async end() {
    const { sql } = this.lab;
    const open = async () => (await sql`SELECT count(*)::int AS n FROM rides WHERE state IN ('searching', 'accepted')`)[0].n;
    const faultsWhileBusy = await this.lab.faults();
    const secondsToEnd = await until(async () => (await open()) === 0, 90);
    const states = await sql`SELECT state, count(*)::int AS rides FROM rides GROUP BY state`;
    return {
      ...this.phones.waits(),
      secondsToEnd,
      rides: Object.fromEntries(states.map(({ state, rides }: { state: string; rides: number }) => [state, rides])),
      faultsWhileBusy,
      faultsAtTheEnd: await this.lab.faults(),
    };
  }

  async stop(): Promise<void> {
    this.phones.close();
    await Promise.all(this.maps.map((map) => map.stop()));
  }

  private async startMap(map: number): Promise<void> {
    const { lab, timersInTheServer } = this;
    const port = FIRST_PORT + map;
    const settings: MapSettings = {
      database: lab.url,
      port,
      map: MAP,
      seconds: SECONDS,
      readyAfterMs: SEND_EVERY_MS,
      timersInTheServer,
    };
    this.maps[map] = await Servers.start({ main: new URL("../run-map.ts", import.meta.url), processes: 1, cpus: lab.cpus.app, settings });
    await this.phones.connect(port);
  }
}
