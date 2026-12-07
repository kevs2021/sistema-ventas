#!/usr/bin/env bash
set -euo pipefail
export PGDATA=/var/lib/postgresql/18/docker
mkdir -p "$PGDATA"
chown postgres:postgres "$PGDATA"
chmod 700 "$PGDATA"
printf 'postgres:5432:replication:replicator:%s\n' "$REPLICATION_PASSWORD" > /var/lib/postgresql/.pgpass
chown postgres:postgres /var/lib/postgresql/.pgpass
chmod 600 /var/lib/postgresql/.pgpass
if [[ ! -s "$PGDATA/PG_VERSION" ]]; then
  gosu postgres pg_basebackup -d 'host=postgres port=5432 user=replicator passfile=/var/lib/postgresql/.pgpass' -D "$PGDATA" -R -X stream --checkpoint=fast
fi
exec gosu postgres postgres -D "$PGDATA" -c hot_standby=on
