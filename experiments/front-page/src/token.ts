import { createHmac, timingSafeEqual } from "node:crypto";

const HEADER = encode({ alg: "HS256", typ: "JWT" });

/** Makes the signed token a person gets when they sign in. */
export function signToken(personId: number, secret: string): string {
  const content = `${HEADER}.${encode({ sub: personId })}`;
  return `${content}.${signature(content, secret).toString("base64url")}`;
}

/** The person a request's bearer token belongs to, or null. */
export function personOf(request: Request, secret: string): number | null {
  const [scheme, token] =
    request.headers.get("authorization")?.split(" ") ?? [];
  const [header, payload, signed] = token?.split(".") ?? [];
  if (scheme !== "Bearer" || header !== HEADER || !payload || !signed)
    return null;

  const given = Buffer.from(signed, "base64url");
  const expected = signature(`${header}.${payload}`, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  return JSON.parse(Buffer.from(payload, "base64url").toString()).sub;
}

function signature(content: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(content).digest();
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}
