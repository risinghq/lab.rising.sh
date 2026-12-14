const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export const CODE_LENGTH = 7;
export const CODE_SPACE = 62n ** BigInt(CODE_LENGTH);

/** Writes a number below CODE_SPACE as exactly CODE_LENGTH characters. */
export function encode(value: bigint): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code = DIGITS[Number(value % 62n)] + code;
    value /= 62n;
  }
  return code;
}
