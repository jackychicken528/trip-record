#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-4173}"

echo "Trip Record website hosting"
echo "Project: $ROOT_DIR"
echo "Host: $HOST"
echo "Port: $PORT"
echo

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is required but was not found in PATH."
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm is required but was not found in PATH."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "node_modules is missing. Installing locked dependencies..."
  npm ci
  echo
fi

echo "Building the production app..."
npm run build
echo

echo "Starting the built website preview server..."
echo "Local URL: http://localhost:$PORT"
if [[ "$HOST" == "0.0.0.0" || "$HOST" == "::" ]]; then
  echo "LAN URL:   http://<this-computer-ip>:$PORT"
fi
echo
echo "Leave this window open while the website is hosted."
echo "Press Ctrl+C to stop hosting."
echo

exec npm run preview -- --host "$HOST" --port "$PORT"
