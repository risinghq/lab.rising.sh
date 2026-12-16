/** The figures that the README and the lesson quote, from results.json. */

import { table } from "@lab/bench-kit/fill";
import results from "../results.json";

const { fanout, slow } = results.sittings[0]!;
const mb = (value: number) => `${value.toLocaleString("en")} MB`;

export const files = ["README.md", "../../skills/system-design/references/lessons/live-chat.md"];

export const figures = {
  "fanout.medianMs": `${fanout["10"].bundled.lagMs.p50} ms`,
  "fanout.p99Ms": `${fanout["10"].bundled.lagMs.p99} ms`,
  "slow.keepMb": mb(slow.keep.serverGrowthMb),
  "slow.table": table(
    ["The server", "Memory the servers added", "Memory in all"],
    [
      ["keeps sending", mb(slow.keep.serverGrowthMb), mb(slow.keep.serverMb)],
      ["skips their frames, sends removals", mb(slow.skip.serverGrowthMb), mb(slow.skip.serverMb)],
      ["closes them", mb(slow.cut.serverGrowthMb), mb(slow.cut.serverMb)],
    ],
  ),
};
