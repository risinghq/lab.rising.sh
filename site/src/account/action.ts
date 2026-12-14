import { explain } from "./passkeys.ts";

/**
 * Runs `work` when the button named `name` in `host` is pressed, once at a time.
 * The line marked `data-message` in `host` shows what it returns, or why it failed.
 */
export function onPress(
  host: HTMLElement,
  name: string,
  work: (button: HTMLButtonElement) => Promise<string | void>,
): void {
  const button = host.querySelector<HTMLButtonElement>(`[data-${name}]`)!;
  button.addEventListener("click", () => void act(host, button, () => work(button)));
}

export async function act(
  host: HTMLElement,
  button: HTMLButtonElement,
  work: () => Promise<string | void>,
): Promise<void> {
  const message = host.querySelector<HTMLElement>("[data-message]")!;
  message.textContent = "";
  button.disabled = true;
  try {
    message.textContent = (await work()) ?? "";
  } catch (error) {
    message.textContent = explain(error);
  } finally {
    button.disabled = false;
  }
}
