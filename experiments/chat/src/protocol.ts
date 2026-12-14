/** The place of a message in its conversation. The first one is 1. */
export type Numbered = [conversation: number, number: number];

export interface Message {
  conversation: number;
  number: number;
  sender: number;
  text: string;
}

/** What an app writes to its connection. */
export type FromApp =
  | { send: { conversation: number; text: string; id: string } }
  | { read: Numbered };

/** What a server writes to an app. */
export type ToApp =
  | { sent: { id: string; number: number } }
  | { refused: { id: string } }
  | { message: Message }
  /** The newest number of each conversation. The app asks for what it does not have. */
  | { newest: Numbered[] }
  /** How far each of these people has read. */
  | { read: { conversation: number; people: [person: number, number: number][] } };

/** Messages in one answer of `GET /conversations/ID/messages?after=NUMBER`. */
export const PAGE = 100;

/** Service restart: the app may connect again at once, to another server. */
export const RESTART = 1012;
