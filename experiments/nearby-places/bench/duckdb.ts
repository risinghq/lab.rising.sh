/** One DuckDB file, used through its command. */
export class DuckDb {
  constructor(
    private readonly file: string,
    private readonly temporary: string,
  ) {}

  async run(sql: string): Promise<void> {
    const process = this.start(sql);
    if (await process.exited) throw new Error("DuckDB failed");
  }

  /** The rows of a query, each a list of its columns as text. */
  async *rows(query: string): AsyncGenerator<string[]> {
    const process = this.start(`COPY (${query}) TO '/dev/stdout' ${AS_TABS}`);
    const decoder = new TextDecoder();
    let rest = "";
    for await (const chunk of process.stdout) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split(
        "\n",
      );
      rest = lines.pop()!;
      for (const line of lines) yield line.split("\t");
    }
    if (await process.exited) throw new Error("DuckDB failed");
  }

  /** Writes the rows of a query as the text format of Postgres's COPY. */
  save(query: string, file: string): Promise<void> {
    return this.run(`COPY (${query}) TO '${file}' ${AS_TABS}`);
  }

  private start(sql: string) {
    const settings = `
      SET temp_directory = '${this.temporary}';
      SET enable_progress_bar = false;`;
    return Bun.spawn(
      [
        "bash",
        "-o",
        "pipefail",
        "-c",
        THROUGH_A_PIPE,
        this.file,
        settings + sql,
      ],
      { stdout: "pipe", stderr: "inherit" },
    );
  }
}

const AS_TABS = `(FORMAT csv, DELIMITER '\t', QUOTE '', ESCAPE '', HEADER false)`;

/** Bun reads a child through a socket, and DuckDB cannot open that as a file. */
const THROUGH_A_PIPE = 'duckdb "$0" -c "$1" | cat';
