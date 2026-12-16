const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** 62 to the 22nd is about 2 to the 131st, too many links to try. */
export const ID_LENGTH = 22;
/** The largest multiple of 62 below 256. A byte above it would favour the first letters. */
const FAIR_BYTES = 248;

/** A link nobody can guess. */
export function newId(): string {
  let id = "";
  while (id.length < ID_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      if (byte < FAIR_BYTES && id.length < ID_LENGTH) id += ALPHABET[byte % 62];
    }
  }
  return id;
}
