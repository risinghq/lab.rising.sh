export type Channel = "mail" | "text";

export interface Outgoing {
  /** The same for every try, so a provider that keeps ids sends it once. */
  id: string;
  to: string;
  kind: string;
  count: number;
}

/** What we need from a company that sends mails or texts. It throws when the message may be tried again. */
export interface Provider {
  send(message: Outgoing): Promise<"accepted" | "no such address">;
}
