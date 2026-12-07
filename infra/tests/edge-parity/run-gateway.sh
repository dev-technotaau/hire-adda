#!/usr/bin/env bash
# ============================================================
# Run the parity suite against the new front door through one SSH tunnel
# ============================================================
# Before any traffic moves, Envoy's ports (10443, 10080) are closed to the
# internet; this forwards them from the server's loopback over a single SSH
# connection and runs parity.mjs in origin mode, gateway phase. Extra
# arguments are passed on (for example --json out.json, --only E14,
# --include-limits).
#
#   infra/tests/edge-parity/run-gateway.sh
#   SSH_KEY=~/.ssh/other SERVER=deploy@host infra/tests/edge-parity/run-gateway.sh --only E21
#
# One connection only: the server's firewall limits SSH to 6 new connections
# in 30 seconds.
# ============================================================
set -euo pipefail

KEY=${SSH_KEY:-$HOME/.ssh/hireadda_deploy}
SERVER=${SERVER:-deploy@145.223.19.154}
HERE=$(cd "$(dirname "$0")" && pwd)

ssh -i "$KEY" -o StrictHostKeyChecking=no -o ExitOnForwardFailure=yes -N \
  -L 10443:127.0.0.1:10443 -L 10080:127.0.0.1:10080 "$SERVER" &
TUNNEL=$!
trap 'kill "$TUNNEL" 2>/dev/null || true' EXIT

for _ in $(seq 1 40); do
  if (exec 3<>/dev/tcp/127.0.0.1/10443) 2>/dev/null; then
    break
  fi
  kill -0 "$TUNNEL" 2>/dev/null || { echo "the SSH tunnel failed" >&2; exit 1; }
  sleep 0.5
done

node "$HERE/parity.mjs" --mode origin --origin 127.0.0.1 --https-port 10443 --http-port 10080 --phase gateway "$@"
