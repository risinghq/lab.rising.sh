/**
 * Reads the id from a message of Postgres's `pgoutput` plugin, or null when the
 * message is not a change to a row. The publication has one column, the id.
 * https://www.postgresql.org/docs/18/protocol-logicalrep-message-formats.html
 */
export function changedId(message: Buffer): number | null {
  const kind = String.fromCharCode(message[0]!);
  if (kind !== "I" && kind !== "U" && kind !== "D") return null;
  // The kind, the table's id, the kind of tuple, the number of columns, the kind of value.
  const lengthAt = 1 + 4 + 1 + 2 + 1;
  const length = message.readInt32BE(lengthAt);
  return Number(message.toString("utf8", lengthAt + 4, lengthAt + 4 + length));
}
