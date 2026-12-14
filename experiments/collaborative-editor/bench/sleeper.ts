/** An editor in a process of its own, so that the bench can freeze it like a laptop that sleeps. */
import { Client } from "../src/client";
import { Editor } from "../src/editor";
import { until } from "./timing";

export interface SleeperSettings {
  url: string;
  session: string;
}

const { url, session }: SleeperSettings = JSON.parse(Bun.env.SETTINGS!);
const client = new Client(Editor.open(session, "", 0), { url, name: "Asleep" });
client.connect();
await until(() => client.live, "the sleeper is live");
client.moveCursor(0);
process.send!("awake");
