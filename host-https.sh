#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

command -v tailscale >/dev/null || { echo "Install and connect Tailscale inside WSL first." >&2; exit 1; }
command -v node >/dev/null || { echo "Node.js is required." >&2; exit 1; }

TRIP_HTTPS_DNS="$(tailscale status --json | node --input-type=module -e '
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const status = JSON.parse(input);
  const dns = status.Self?.DNSName?.replace(/\.$/, "");
  if (status.BackendState !== "Running" || !dns || !status.CurrentTailnet?.MagicDNSEnabled) {
    console.error("Connect Tailscale and enable MagicDNS first."); process.exit(1);
  }
  process.stdout.write(dns);
')"

export PORT="${PORT:-4173}"
export HOST="${HOST:-127.0.0.1}"
export TRIP_RECORD_ALLOWED_HOSTS="${TRIP_RECORD_ALLOWED_HOSTS:+$TRIP_RECORD_ALLOWED_HOSTS,}$TRIP_HTTPS_DNS"
export TRIP_RECORD_HTTPS_ORIGIN="https://$TRIP_HTTPS_DNS"

tailscale serve --bg "http://127.0.0.1:$PORT"
echo "HTTPS URL: https://$TRIP_HTTPS_DNS/"
echo "Connect your phone to Tailscale, open this URL in Safari, and add it to the Home Screen."
exec ./host-website.sh
