#!/bin/bash
# Runs a command with a loopback of its own. The machine's loopback may track
# every connection in a table, and that table is full long before a million.
exec unshare --user --net --map-users=0,0,65536 --map-groups=0,0,65536 \
  bash -c 'ip link set lo up && exec "$@"' isolated "$@"
