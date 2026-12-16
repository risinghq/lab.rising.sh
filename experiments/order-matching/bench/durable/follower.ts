import { Book, fillsFor } from "../../src/book";
import { Journal } from "../../src/journal";
import { ADD, CANCEL, TradeSum } from "../../src/stream";
import { BATCH_ORDERS, SILENCE_MS } from "../settings";

/**
 * The copy: it writes the primary's orders to its own disk, tells the primary
 * how many it holds, and matches them on its own book so it can take over at
 * once. With WATCH 1 it takes over after SILENCE_MS with no word from the
 * primary. A closed connection does not count: a host that loses its power or
 * its network sends no close. A primary that has sent every order and waits
 * for its acks is silent too, so a run that ends on its own does not watch.
 *
 * bun follower.ts PORT JOURNAL CAPACITY ORDER_IDS WATCH
 */
const [port, path, capacity, ids, watching] = Bun.argv.slice(2).map((arg, n) => (n === 1 ? arg : Number(arg))) as [number, string, number, number, number];
const now = () => performance.timeOrigin + performance.now();

const book = Book.create(ids);
const fills = fillsFor(ids);
const sum = new TradeSum();
let applied = 0;
let heard = 0;
let primary: Bun.Socket | undefined;
/** Ack bytes the socket has not taken yet. */
let unsent = new Uint8Array(0);

const journal = await Journal.open(path, capacity, BATCH_ORDERS, (orders) => {
  const ack = new Uint8Array(unsent.byteLength + 4);
  ack.set(unsent);
  new DataView(ack.buffer).setUint32(unsent.byteLength, orders, true);
  unsent = ack;
  sendAcks();
});

function sendAcks(): void {
  if (!primary || unsent.byteLength === 0) return;
  unsent = unsent.subarray(Math.max(0, primary.write(unsent)));
}

const listener = Bun.listen({
  hostname: "127.0.0.1",
  port,
  socket: {
    open(socket) {
      primary = socket;
    },
    data(_, data) {
      heard = now();
      journal.appendBytes(data);
      apply();
    },
    drain: () => sendAcks(),
  },
});

function apply(): void {
  const { records } = journal;
  for (const count = journal.count; applied < count; applied++) {
    const at = applied * 6;
    const kind = records[at + 1]!;
    if (kind === CANCEL) book.cancel(records[at + 2]!, records[at + 5]!);
    else {
      book.submit(records[at + 2]!, records[at + 3] === 1, records[at + 4]!, records[at + 5]!, kind === ADD, fills);
      sum.add(fills);
    }
  }
}

const watch = setInterval(async () => {
  if (heard === 0 || now() - heard <= SILENCE_MS) return;
  clearInterval(watch);
  const tookOverAt = now();
  primary = undefined;
  listener.stop(true);
  await journal.close();
  process.send!({ tookOverAt, applied, durable: journal.durable, trades: sum.trades, shares: sum.shares, sum: sum.sum });
  process.exit(0);
}, 1);
if (!watching) clearInterval(watch);

process.send!("ready");
