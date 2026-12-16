import { existsSync, renameSync } from "node:fs";
import { searchText } from "../src/search-text";

const SOURCE = "https://dumps.wikimedia.org/other/pageviews";
const TRIES = 4;

/** The file of one hour, such as "2026-12-01T14". */
export function hourUrl(hour: string): string {
  const [date, time] = hour.split("T") as [string, string];
  const [y, m, d] = date.split("-");
  return `${SOURCE}/${y}/${y}-${m}/pageviews-${y}${m}${d}-${time}0000.gz`;
}

/**
 * One hour of English page views as rows to load: "label TAB text TAB views".
 * The download and the rows stay in `directory`, so a second sitting reads them again.
 */
export async function hourRows(directory: string, hour: string, label: number): Promise<string> {
  const rows = `${directory}/${hour}.tsv`;
  if (existsSync(rows)) return rows;
  const file = `${directory}/${hour}.gz`;
  if (!existsSync(file)) await download(hourUrl(hour), file);
  const views = new Map<string, number>();
  const text = new TextDecoder().decode(Bun.gunzipSync(await Bun.file(file).bytes()));
  for (const line of text.split("\n")) {
    const [project, title, count] = line.split(" ");
    if (!project || !title || !count) continue;
    const q = searchText(project, title);
    if (q) views.set(q, (views.get(q) ?? 0) + Number(count));
  }
  const out: string[] = [];
  for (const [q, n] of views) out.push(`${label}\t${q}\t${n}\n`);
  await Bun.write(`${rows}.part`, out.join(""));
  renameSync(`${rows}.part`, rows);
  return rows;
}

async function download(url: string, file: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { "user-agent": "lab-bench/1.0" } });
    if (response.ok) {
      // A download cut short must not look like a finished file.
      await Bun.write(`${file}.part`, response);
      renameSync(`${file}.part`, file);
      return;
    }
    if (attempt === TRIES) throw new Error(`${url}: ${response.status}`);
    await Bun.sleep(5000 * attempt);
  }
}
