"""Consistent backups of every operational PostgreSQL database and Mongo reports."""
import argparse
import datetime
import hashlib
import json
import os
import subprocess
from pathlib import Path

SERVICES = ["identity", "inventory", "sales", "purchasing", "billing", "expenses"]
WRITERS = SERVICES + ["reports"]
DATABASES = [f"usnack_{service}" for service in SERVICES] + ["postgres"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--project", default="sistema-ventas")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    os.chdir(root)
    compose = ["docker", "compose", "-p", args.project]
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    target = root / ".local" / "backups" / args.project / stamp
    target.mkdir(parents=True, mode=0o700, exist_ok=False)
    running = subprocess.check_output(
        compose + ["ps", "--services", "--status", "running"], text=True
    ).split()
    if "postgres" not in running or "mongo" not in running:
        raise SystemExit("PostgreSQL y MongoDB deben estar activos para respaldar.")
    writers = [service for service in WRITERS if service in running]
    manifest = {
        "format": 2,
        "project": args.project,
        "utc": stamp,
        "postgres_databases": DATABASES,
        "files": {},
    }

    def record(path):
        path.chmod(0o600)
        manifest["files"][path.name] = hashlib.sha256(path.read_bytes()).hexdigest()

    try:
        if writers:
            subprocess.run(compose + ["stop", *writers], check=True)
        for database in DATABASES:
            path = target / f"{database}.dump"
            with path.open("wb") as stream:
                subprocess.run(
                    compose + ["exec", "-T", "postgres", "pg_dump", "-U", "postgres", "-Fc", database],
                    stdout=stream, check=True,
                )
            record(path)

        roles = target / "roles.sql"
        with roles.open("wb") as stream:
            subprocess.run(
                compose + ["exec", "-T", "postgres", "pg_dumpall", "-U", "postgres", "--roles-only"],
                stdout=stream, check=True,
            )
        record(roles)

        mongo = target / "usnack_reports.archive.gz"
        with mongo.open("wb") as stream:
            subprocess.run(
                compose + [
                    "exec", "-T", "mongo", "sh", "-ec",
                    'mongodump --username "$MONGO_INITDB_ROOT_USERNAME" '
                    '--password "$MONGO_INITDB_ROOT_PASSWORD" '
                    '--authenticationDatabase admin --db usnack_reports --archive --gzip',
                ],
                stdout=stream, check=True,
            )
        record(mongo)
        (target / "manifest.json").write_text(
            json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
        )
        (target / "manifest.json").chmod(0o600)
    finally:
        if writers:
            subprocess.run(compose + ["start", *writers], check=True)

    print(f"Respaldo completo: {target}")
    print("Incluye seis bases operativas, la base de control PostgreSQL, roles y MongoDB usnack_reports.")


if __name__ == "__main__":
    main()
