#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
project=sistema-ventas-test
probe() {
  docker run --rm --network "${project}_app" --env-file .env \
    -v "$PWD/tests:/tests:ro" -v "$PWD/test-results:/results" --user 0 \
    usnack-backend:local python /tests/recovery_probe.py "$1"
}
probe prepare
trap 'docker compose -p "$project" start billing >/dev/null' EXIT INT TERM
docker compose -p "$project" stop billing
probe outage
docker compose -p "$project" start billing
probe recover
