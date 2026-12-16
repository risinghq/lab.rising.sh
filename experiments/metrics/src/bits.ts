/** Writes values of up to 32 bits each into a growing byte buffer. */
export class BitWriter {
  private bytes = new Uint8Array(64);
  private length = 0;

  write(value: number, bits: number): void {
    for (let bit = bits - 1; bit >= 0; bit--) this.push((value >>> bit) & 1);
  }

  /** The bits from `high` down to `low` of the 64-bit number held as two 32-bit halves. */
  writeRange(hi: number, lo: number, high: number, low: number): void {
    for (let bit = high; bit >= low; bit--) {
      this.push(bit >= 32 ? (hi >>> (bit - 32)) & 1 : (lo >>> bit) & 1);
    }
  }

  get bitLength(): number {
    return this.length;
  }

  finish(): Uint8Array {
    return this.bytes.slice(0, Math.ceil(this.length / 8));
  }

  private push(bit: number): void {
    const byte = this.length >>> 3;
    if (byte === this.bytes.length) {
      const grown = new Uint8Array(this.bytes.length * 2);
      grown.set(this.bytes);
      this.bytes = grown;
    }
    if (bit) this.bytes[byte]! |= 0x80 >>> (this.length & 7);
    this.length++;
  }
}

export class BitReader {
  private position = 0;

  constructor(private readonly bytes: Uint8Array) {}

  bit(): number {
    const bit = (this.bytes[this.position >>> 3]! >>> (7 - (this.position & 7))) & 1;
    this.position++;
    return bit;
  }

  /** An unsigned value of up to 32 bits. */
  read(bits: number): number {
    let value = 0;
    for (let i = 0; i < bits; i++) value = value * 2 + this.bit();
    return value;
  }
}
