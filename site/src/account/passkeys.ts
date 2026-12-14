import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import type { Prompt } from "../../shared/account.ts";
import { call } from "./api.ts";

export const supported = browserSupportsWebAuthn;

async function make(route: "create" | "passkey"): Promise<void> {
  const { ticket, options } = await call<Prompt<PublicKeyCredentialCreationOptionsJSON>>(
    `${route}/start`,
  );
  const response = await startRegistration({ optionsJSON: options });
  await call(`${route}/finish`, { ticket, response });
}

export const createAccount = () => make("create");
export const addPasskey = () => make("passkey");

export async function signIn(): Promise<void> {
  const { ticket, options } =
    await call<Prompt<PublicKeyCredentialRequestOptionsJSON>>("sign-in/start");
  const response = await startAuthentication({ optionsJSON: options });
  await call("sign-in/finish", { ticket, response });
}

/** What to tell the reader when an action on the account fails. */
export function explain(error: unknown): string {
  if (!(error instanceof Error)) return "That did not work. Try again.";
  if (error.name === "NotAllowedError") return "You closed the prompt, or it ran out of time.";
  if (error.name === "InvalidStateError") return "This device already has a passkey for the lab.";
  return error.message;
}
