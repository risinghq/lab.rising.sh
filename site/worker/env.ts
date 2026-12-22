import type { Account } from "./account/account.ts";
import type { Claim } from "./account/claim.ts";
import type { Meter } from "./meter.ts";
import type { Ticket } from "./ticket.ts";

export interface Env {
  ASSETS: Fetcher;
  METER: DurableObjectNamespace<Meter>;
  ACCOUNT: DurableObjectNamespace<Account>;
  CLAIM: DurableObjectNamespace<Claim>;
  TICKET: DurableObjectNamespace<Ticket>;
  PACE: RateLimit;
  AI: Ai;
  VIEWS: AnalyticsEngineDataset;
  ANTHROPIC_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITLAB_CLIENT_ID?: string;
  GITLAB_CLIENT_SECRET?: string;
}

export const refuse = (status: number, reason: string) => Response.json({ reason }, { status });
