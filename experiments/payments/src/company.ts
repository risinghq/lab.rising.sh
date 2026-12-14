export type Result = "paid" | "refused";

export interface Charge {
  /** The same key charges once, until the company forgets the key. */
  key: string;
  /** Our own id of the payment. The company keeps it with the charge for good. */
  reference: string;
  amount: number;
  currency: string;
}

/** One line of the list that the company sends for a day. */
export interface ListedCharge {
  reference: string;
  amount: number;
  currency: string;
}

/** The company that moves the money. Any call can be slow, or fail after the money moved. */
export interface CardCompany {
  charge(charge: Charge): Promise<Result>;
  /** What became of a payment, or null when the company never had it. */
  find(reference: string): Promise<Result | null>;
  refund(key: string, reference: string, amount: number): Promise<void>;
}
