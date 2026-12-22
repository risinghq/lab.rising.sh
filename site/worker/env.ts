import type { Account } from "./account/account.ts";
import type { Meter } from "./meter.ts";
import type { Ticket } from "./ticket.ts";

export interface Env {
  ASSETS: Fetcher;
  METER: DurableObjectNamespace<Meter>;
  ACCOUNT: DurableObjectNamespace<Account>;
  TICKET: DurableObjectNamespace<Ticket>;
  PACE: RateLimit;
  AI: Ai;
  VIEWS: AnalyticsEngineDataset;
  ANTHROPIC_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
}

export const refuse = (status: number, reason: string) => Response.json({ reason }, { status });
