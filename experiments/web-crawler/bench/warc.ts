import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";

export interface WarcRecord {
  type: string;
  target: string;
  block: Buffer;
}

const BLANK = Buffer.from("\r\n\r\n");

/** The records of a WARC file, gzipped one record at a time. */
export async function* warcRecords(file: string): AsyncGenerator<WarcRecord> {
  let buffer: Buffer = Buffer.alloc(0);
  const stream = Readable.fromWeb(Bun.file(file).stream() as never).pipe(
    createGunzip(),
  );
  for await (const chunk of stream) {
    buffer = buffer.length
      ? Buffer.concat([buffer, chunk as Buffer])
      : (chunk as Buffer);
    for (;;) {
      const end = buffer.indexOf(BLANK);
      if (end < 0) break;
      const head = buffer.subarray(0, end).toString("latin1");
      const length = Number(field(head, "Content-Length"));
      // Each record ends with a blank line after its block.
      const total = end + 4 + length + 4;
      if (buffer.length < total) break;
      yield {
        type: field(head, "WARC-Type") ?? "",
        target: field(head, "WARC-Target-URI") ?? "",
        block: buffer.subarray(end + 4, end + 4 + length),
      };
      buffer = buffer.subarray(total);
    }
  }
}

/** The status, content type and body of a stored HTTP response. */
export function httpResponse(block: Buffer) {
  const end = block.indexOf(BLANK);
  if (end < 0) return null;
  const head = block.subarray(0, end).toString("latin1");
  return {
    status: Number(head.split(" ", 2)[1]),
    type: (field(head, "Content-Type") ?? "").toLowerCase(),
    body: block.subarray(end + 4),
  };
}

function field(head: string, name: string): string | undefined {
  const match = new RegExp(`\\r\\n${name}:[ \\t]*([^\\r]*)`, "i").exec(head);
  return match?.[1]?.trim();
}
