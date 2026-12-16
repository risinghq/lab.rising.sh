import { afterAll, beforeAll, expect, test } from "bun:test";
import { Link } from "./link";

const ECHO_PORT = 15991;
const LINK_PORT = 15992;
const ROUND_TRIP_MS = 60;

let echo: Bun.TCPSocketListener<undefined>;
let link: Link;

beforeAll(async () => {
  echo = Bun.listen({
    hostname: "127.0.0.1",
    port: ECHO_PORT,
    socket: { data: (socket, bytes) => void socket.write(bytes) },
  });
  link = await Link.start({ target: ECHO_PORT, port: LINK_PORT, roundTripMs: ROUND_TRIP_MS, cpus: [0] });
});

afterAll(async () => {
  await link.stop();
  echo.stop(true);
});

/** A connection through the link, and the time each answer took. */
async function connect() {
  const answers: ((text: string) => void)[] = [];
  const socket = await Bun.connect({
    hostname: "127.0.0.1",
    port: LINK_PORT,
    socket: { data: (_, bytes) => answers.shift()?.(bytes.toString()) },
  });
  const ask = async (text: string) => {
    const started = performance.now();
    const answer = new Promise<string>((resolve) => answers.push(resolve));
    socket.write(text);
    return { answer: await answer, ms: performance.now() - started };
  };
  return { socket, ask };
}

test("a first message waits out the handshake, and later ones take one round trip", async () => {
  const { socket, ask } = await connect();
  const first = await ask("one");
  const second = await ask("two");
  socket.end();
  expect(first.answer).toBe("one");
  expect(first.ms).toBeGreaterThanOrEqual(2 * ROUND_TRIP_MS - 2);
  expect(second.answer).toBe("two");
  expect(second.ms).toBeGreaterThanOrEqual(ROUND_TRIP_MS - 2);
  expect(second.ms).toBeLessThan(2 * ROUND_TRIP_MS);
});

test("a cut link holds what was sent and delivers it once healed", async () => {
  const { socket, ask } = await connect();
  await ask("warm");
  await link.cut();
  const held = ask("held");
  const early = await Promise.race([held.then(() => "crossed"), Bun.sleep(3 * ROUND_TRIP_MS).then(() => "held")]);
  await link.heal();
  const { answer } = await held;
  socket.end();
  expect(early).toBe("held");
  expect(answer).toBe("held");
});
