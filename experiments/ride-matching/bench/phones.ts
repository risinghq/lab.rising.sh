import { seeded } from "@lab/bench-kit/random";
import { Rides } from "../src/rides";
import { Fleet } from "./fleet";
import { DRIVERS, SECONDS, SEND_EVERY_MS, type Lab } from "./lab";
import { delays } from "./pace";
import { BYTES_A_POSITION } from "./wire";

const TICK_MS = 100;
const RIDE_MS = 20_000;
/** The driver's phone takes an answer for this long, two seconds less than the server. */
const PHONE_SECONDS = 12;

/** The apps of all drivers and riders. They answer, they drive, and they send their positions. */
export class Phones {
  readonly firstOfferMs: number[] = [];
  readonly yesMs: number[] = [];
  asked = 0;
  /** A yes that the server did not take. */
  tooLate = 0;

  private readonly fleet = new Fleet();
  private readonly free = new Uint8Array(DRIVERS).fill(1);
  private readonly askedAt = new Map<number, number>();
  private readonly told = new Set<number>();
  private readonly random = seeded(23);
  private readonly rides: Rides;
  private readonly sockets = new Map<number, WebSocket>();
  private tick = 0;
  private readonly timer = setInterval(() => this.sendPositions(), TICK_MS);

  constructor(lab: Lab) {
    this.rides = new Rides(lab.sql, SECONDS);
  }

  /** Opens the connection to the map process on this port, in place of the one before. */
  async connect(port: number): Promise<void> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    socket.onmessage = ({ data }) => {
      const { driver, ride } = JSON.parse(String(data));
      void this.hear(driver, ride);
    };
    await new Promise((open, failed) => {
      socket.onopen = open;
      socket.onerror = failed;
    });
    this.sockets.set(port, socket);
  }

  async ask(rider: number): Promise<void> {
    const from = performance.now();
    const ride = await this.rides.ask(rider, this.fleet.somewhere());
    this.asked++;
    this.askedAt.set(ride, from);
  }

  waits() {
    return { asked: this.asked, firstOffer: delays(this.firstOfferMs), yes: delays(this.yesMs), tooLate: this.tooLate };
  }

  close(): void {
    clearInterval(this.timer);
    for (const socket of this.sockets.values()) socket.close();
  }

  private async hear(driver: number, ride: number): Promise<void> {
    if (!this.told.has(ride)) {
      this.told.add(ride);
      this.firstOfferMs.push(performance.now() - this.askedAt.get(ride)!);
    }
    this.free[driver] = 0;
    const mood = this.random();
    if (mood > 0.8) {
      await Bun.sleep(PHONE_SECONDS * 1000);
      this.free[driver] = 1;
      return;
    }
    await Bun.sleep(1000 + this.random() * 5000);
    if (mood > 0.6) {
      await this.rides.decline(ride, driver);
    } else if (await this.rides.accept(ride, driver)) {
      this.yesMs.push(performance.now() - this.askedAt.get(ride)!);
      await Bun.sleep(RIDE_MS);
      await this.rides.finish(ride, driver);
    } else this.tooLate++;
    this.free[driver] = 1;
  }

  /** Every driver sends once in four seconds, and each tick has its part of them. */
  private sendPositions(): void {
    const ticks = SEND_EVERY_MS / TICK_MS;
    const part = this.tick++ % ticks;
    const view = new DataView(new ArrayBuffer(Math.ceil((DRIVERS - part) / ticks) * BYTES_A_POSITION));
    for (let driver = part, at = 0; driver < DRIVERS; driver += ticks, at += BYTES_A_POSITION) {
      this.fleet.move(driver);
      view.setUint32(at, driver * 2 + this.free[driver]!, true);
      view.setFloat32(at + 4, this.fleet.x[driver]!, true);
      view.setFloat32(at + 8, this.fleet.y[driver]!, true);
    }
    for (const socket of this.sockets.values()) if (socket.readyState === WebSocket.OPEN) socket.send(view.buffer);
  }
}
