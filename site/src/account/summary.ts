// What the account last said about itself, for the parts of the account page.

import type { AccountSummary } from "../../shared/account.ts";
import { call } from "./api.ts";

const listeners = new Set<(summary: AccountSummary) => void>();
let summary: AccountSummary | undefined;

export function onSummary(listener: (summary: AccountSummary) => void): void {
  listeners.add(listener);
  if (summary) listener(summary);
}

export async function refreshSummary(): Promise<void> {
  summary = await call<AccountSummary>("summary");
  for (const listener of listeners) listener(summary);
}
