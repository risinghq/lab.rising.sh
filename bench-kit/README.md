# Bench kit

The parts that every experiment's bench needs: a load that keeps its rate, a
search for the highest rate that passes, and the processes it measures. An
experiment adds its own traffic, data and runs.

- `loader.ts`: one load process. An experiment's `bench/loader.ts` gives it the
  requests to send.
- `load.ts`: starts the load processes and adds up what they saw.
- `capacity.ts`: doubles the rate until a probe fails, then narrows the gap.
- `servers.ts`, `postgres-server.ts` and `redis-server.ts`: the processes under
  test, each held to its own CPUs.
- `histogram.ts`: waiting times, added up over several processes.
- `bar-chart.ts` and `line-chart.ts`: the charts in an experiment's `charts/`.
- `fill.ts`: puts the figures from an experiment's `bench/figures.ts` in
  place of each `⟨key⟩` in its README and lesson. Run
  `bun ../../bench-kit/fill.ts` in the experiment's folder. `fill.test.ts`
  fails while a mark is left or a figure is quoted nowhere.
- `sittings.ts`: does every run twice and saves after each one. A run that
  throws is saved with its error and the others go on. `RESUME=1` keeps what
  the file holds and does only the runs it lacks or that failed. A run named
  on the command line is done again.
- `isolated.sh`: runs a command on a loopback that does not track connections.
