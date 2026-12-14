import { queueOf } from "../../src/messages";
import type { Lab, Workers } from "../lab";
import { pace, until } from "../pace";
import { ProviderServer } from "../provider";

const LIKES_A_SECOND = 1000;
const SECONDS = 20;
const PHOTOS = 100;
const COLLECT_SECONDS = 2;

const ways: Record<string, Workers["mistake"]> = {
  "a lent message collects": "a lent message collects",
  "lending closes the message": undefined,
};

/** Likes of 100 photos, while workers send the messages that collect them. */
export async function likes(lab: Lab) {
  const results: Record<string, object> = {};
  for (const [name, mistake] of Object.entries(ways)) {
    await lab.clear();
    const provider = new ProviderServer({ slowMs: [50, 150], keepsIds: true });
    const workers = await lab.startWorkers(2, { mail: provider, text: provider }, {
      mistake,
      places: { text: 100 },
      lines: [{ queue: queueOf("like", "text"), channel: "text", places: "text", allowance: null }],
    });
    try {
      await pace(LIKES_A_SECOND, SECONDS, () => {
        const photo = 1 + Math.floor(Math.random() * PHOTOS);
        return lab.messages.like(photo, `photo ${photo}`, COLLECT_SECONDS);
      });
      await until(async () => (await lab.waiting()) === 0, 30);
      const sent = [...provider.delivered.values()];
      results[name] = {
        likes: LIKES_A_SECOND * SECONDS,
        texts: sent.length,
        likesTold: sent.reduce((sum, { count }) => sum + count, 0),
      };
    } finally {
      await workers.stop();
      await provider.stop();
    }
  }
  return { photos: PHOTOS, collectSeconds: COLLECT_SECONDS, ways: results };
}
