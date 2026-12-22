import { account } from "./account/handler.ts";
import { draw } from "./draw/handler.ts";
import { edit } from "./edit/handler.ts";
import type { Env } from "./env.ts";
import { interview } from "./interview/handler.ts";
import { points } from "./points/handler.ts";
import { transcribe } from "./transcribe/handler.ts";
import { speechToken } from "./transcribe/token.ts";
import { view } from "./view.ts";

export { Account } from "./account/account.ts";
export { Claim } from "./account/claim.ts";
export { Meter } from "./meter.ts";
export { Ticket } from "./ticket.ts";

const ACCOUNT = "/api/account/";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/interview") return interview(request, env, ctx);
    if (pathname === "/api/draw") return draw(request, env, ctx);
    if (pathname === "/api/edit") return edit(request, env, ctx);
    if (pathname === "/api/points") return points(request, env, ctx);
    if (pathname === "/api/transcribe") return transcribe(request, env, ctx);
    if (pathname === "/api/speech-token") return speechToken(request, env);
    if (pathname === "/api/view") return view(request, env);
    if (pathname.startsWith(ACCOUNT)) return account(request, env, pathname.slice(ACCOUNT.length));
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
