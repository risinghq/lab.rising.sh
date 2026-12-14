import { aiServing } from "./ai-serving.ts";
import { jobScheduler } from "./job-scheduler.ts";
import { rateLimiter } from "./rate-limiter.ts";
import type { Sim } from "./sim.ts";
import { socialFeed } from "./social-feed.ts";
import { ticketBooking } from "./ticket-booking.ts";
import { urlShortener } from "./url-shortener.ts";

/** The builds, by the drill they belong to. A drill without one has a quiz only. */
export const SIMS: Record<string, Sim> = {
  "ai-serving": aiServing,
  "job-scheduler": jobScheduler,
  "rate-limiter": rateLimiter,
  "social-feed": socialFeed,
  "ticket-booking": ticketBooking,
  "url-shortener": urlShortener,
};
