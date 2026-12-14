export const MODEL = "claude-haiku-5-5";

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

/** The fields of a Messages API response that are read here. */
export interface Message {
  stop_reason: string;
  content: { type: string; text?: string }[];
  usage: Usage;
}

export async function askClaude(key: string, body: object, signal?: AbortSignal): Promise<Message> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw new Error(`Claude answered ${response.status}: ${await response.text()}`);
  return (await response.json()) as Message;
}

/** US dollars for each token. Writing the cache costs more than reading the input plainly. */
const PRICE = { input: 0.1e-6, output: 0.5e-6, cacheWrite: 0.125e-6, cacheRead: 0.01e-6 };

export function costOf(usage: Usage): number {
  return (
    usage.input_tokens * PRICE.input +
    usage.output_tokens * PRICE.output +
    (usage.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite +
    (usage.cache_read_input_tokens ?? 0) * PRICE.cacheRead
  );
}
