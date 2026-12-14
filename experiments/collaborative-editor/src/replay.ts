import { composeAll } from "./change";
import type { LoggedEdit } from "./store";
import type { Step } from "./messages";

/**
 * Makes edits as short as they can be for someone who missed them. What others
 * did in a row becomes one step. Edits of `session` stay apart, because they
 * tell that editor which of its own edits are in the log.
 */
export function shorten(edits: LoggedEdit[], session: string): Step[] {
  const steps: Step[] = [];
  let others: LoggedEdit[] = [];
  const endRun = () => {
    if (others.length)
      steps.push([
        others.at(-1)!.version,
        null,
        composeAll(others.map(({ change }) => change)),
      ]);
    others = [];
  };
  for (const edit of edits) {
    if (edit.session !== session) others.push(edit);
    else {
      endRun();
      steps.push([edit.version, session, edit.change]);
    }
  }
  endRun();
  return steps;
}
