# Bench kit

The parts that every experiment's bench needs: a load that keeps its rate, a
search for the highest rate that passes, and the processes it measures. An
experiment adds its own traffic, data and runs.

- `loader.ts`: one load process. An experiment's `bench/loader.ts` gives it the
  requests to send.
- `load.ts`: starts the load processes and adds up what they saw.
- `capacity.ts`: doubles the rate until a probe fails, then narrows the gap.
- `servers.ts` and `postgres-server.ts`: the processes under test, each held to
  its own CPUs.
- `sittings.ts`: does every run twice and saves after each one.
- `isolated.sh`: runs a command on a loopback that does not track connections.
