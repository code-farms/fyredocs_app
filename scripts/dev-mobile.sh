#!/usr/bin/env bash
# Start Metro for on-device (dev-client) testing, pointing the app at this Mac's
# current LAN IP — derived at runtime, never hardcoded. Also prints the matching
# backend one-liner so presigned upload/download URLs use the same reachable host.
set -euo pipefail

IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
if [ -z "${IP:-}" ]; then
  echo "Could not resolve a LAN IP (Wi-Fi off?). Connect to Wi-Fi and retry." >&2
  exit 1
fi

ORIGIN="http://$IP"
echo "LAN IP: $IP"
echo "App API base : $ORIGIN"
echo
echo "Backend: recreate job-service so presigned URLs use this host (run in a"
echo "separate terminal, from fyredocs_backend/ — adapt to your compose setup):"
echo "  PUBLIC_ORIGIN=\"$ORIGIN\" docker compose -p fyredocs -f deployment/docker-compose.yml up -d job-service"
echo
echo "Starting Metro (dev-client)…"
cd "$(dirname "$0")/.."
EXPO_PUBLIC_API_BASE_URL="$ORIGIN" exec npx expo start --dev-client -c
