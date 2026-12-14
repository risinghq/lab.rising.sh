import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server";

/** The site that a passkey belongs to, from the address of the request. */
export interface Site {
  origin: string;
  hostname: string;
}

const bytesOf = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const hexOf = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** The passkey carries the account's id, so signing in asks for no name. */
export function accountIdIn(response: AuthenticationResponseJSON): string {
  const handle = response.response.userHandle ?? "";
  const binary = atob(handle.replaceAll("-", "+").replaceAll("_", "/"));
  return hexOf(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

export function newPasskeyOptions(site: Site, accountId: string, known: WebAuthnCredential[]) {
  const day = new Date().toISOString().slice(0, 10);
  return generateRegistrationOptions({
    rpName: "lab.rising.sh",
    rpID: site.hostname,
    // The reader gives no name, so the date tells two accounts apart.
    userName: `Lab account, ${day}`,
    userID: bytesOf(accountId),
    attestationType: "none",
    excludeCredentials: known.map(({ id, transports }) => ({ id, transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
}

export const signInOptions = (site: Site) =>
  generateAuthenticationOptions({ rpID: site.hostname, userVerification: "preferred" });

/** Throws for a response that is not a passkey made for this challenge and site. */
export async function readNewPasskey(
  site: Site,
  challenge: string,
  response: RegistrationResponseJSON,
): Promise<WebAuthnCredential> {
  const { registrationInfo } = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: site.origin,
    expectedRPID: site.hostname,
    requireUserVerification: false,
  });
  if (!registrationInfo) throw new Error("The passkey was not verified");
  return registrationInfo.credential;
}

/** The new counter of the passkey. Throws when its signature is wrong. */
export async function checkSignature(
  site: Site,
  challenge: string,
  response: AuthenticationResponseJSON,
  credential: WebAuthnCredential,
): Promise<number> {
  const { verified, authenticationInfo } = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: site.origin,
    expectedRPID: site.hostname,
    credential,
    requireUserVerification: false,
  });
  if (!verified) throw new Error("The signature is wrong");
  return authenticationInfo.newCounter;
}
