#!/usr/bin/env bash
set -euo pipefail
printf '\nhost replication replicator all scram-sha-256\n' >> "$PGDATA/pg_hba.conf"
