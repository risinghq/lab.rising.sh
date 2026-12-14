import { gzipSync } from "node:zlib";

/** The ways the server can compress an answer. */
export const ENCODINGS = {
  /** What most middleware does when nobody sets a level. */
  "gzip-6": { name: "gzip", compress: (text: string) => gzipSync(text) },
  "gzip-1": {
    name: "gzip",
    compress: (text: string) =>
      Bun.gzipSync(text, { level: 1, library: "libdeflate" }),
  },
  "zstd-1": {
    name: "zstd",
    compress: (text: string) => Bun.zstdCompressSync(text, { level: 1 }),
  },
  none: { name: "identity", compress: (text: string) => Buffer.from(text) },
} as const;

export type EncodingName = keyof typeof ENCODINGS;

export interface Page {
  /** Null when there is nothing to show. */
  json: string | null;
  compressed: Uint8Array | null;
}

/** Holds an answer in both forms: compressed, and plain for a client that cannot read that. */
export class PageEncoder {
  private readonly encoding;

  constructor(encoding: EncodingName) {
    this.encoding = ENCODINGS[encoding];
  }

  page(content: object | null): Page {
    if (!content) return { json: null, compressed: null };
    const json = JSON.stringify(content);
    return { json, compressed: this.encoding.compress(json) };
  }

  respond({ json, compressed }: Page, request: Request): Response {
    if (json === null) return new Response(null, { status: 404 });
    const headers: Record<string, string> = {
      "content-type": "application/json",
      vary: "accept-encoding",
    };
    const { name } = this.encoding;
    if (
      name === "identity" ||
      !request.headers.get("accept-encoding")?.includes(name)
    ) {
      return new Response(json, { headers });
    }
    headers["content-encoding"] = name;
    return new Response(compressed as Uint8Array<ArrayBuffer>, { headers });
  }
}
