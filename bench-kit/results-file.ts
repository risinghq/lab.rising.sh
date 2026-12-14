/** Indented JSON with each list of numbers on one line. */
function readable(results: unknown): string {
  const json = JSON.stringify(results, null, 2);
  return (
    json.replace(/\[[\d\s,.]+\]/g, (list) => list.replace(/\s+/g, " ")) + "\n"
  );
}

export const saveResults = (file: URL, results: unknown) =>
  Bun.write(file, readable(results));
