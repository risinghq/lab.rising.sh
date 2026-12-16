import type { Lab } from "../lab";

/** A day of pastes with the body in the row, and with only a pointer to it. */
export async function fill(lab: Lab) {
  return lab.fill();
}
