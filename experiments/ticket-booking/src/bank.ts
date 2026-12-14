export type Answer = "yes" | "no";

/** The company that moves the money. Any call can be slow, or fail after the money moved. */
export interface Bank {
  /** The same key charges once and gets the same answer again. */
  charge(key: string, amount: number): Promise<Answer>;
  /** What became of a key, or null while it is not decided. */
  ask(key: string): Promise<Answer | null>;
  /** After this, the key is decided: `yes` when the money had already moved, or else `no` for good. */
  cancel(key: string): Promise<Answer>;
  refund(key: string): Promise<void>;
}
