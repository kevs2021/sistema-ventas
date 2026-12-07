"""Restore a complete transfer backup into a fresh Compose database volume only."""
import argparse
import hashlib

import json
import os
import re
import subprocess
import time
from pathlib import Path

SERVICES = ["identity", "inventory", "sales", "purchasing", "billing", "expenses"]
DATABASES = [f"usnack_{service}" for service in SERVICES]
ALL_DATABASES = DATABASES + ["postgres"]


def run(command, **kwargs):
    subprocess.run(command, check=True, **kwargs)


def capture(command):
    return subprocess.check_output(command, text=True).strip()


def wait_for(command, label):
    for _ in range(60):
        result = subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if result.returncode == 0:
            return
        time.sleep(1)
    raise SystemExit(f"{label} no quedó listo en 60 segundos.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backup", required=True, type=Path, help="Carpeta que contiene manifest.json")
    parser.add_argument("--project", default="sistema-ventas", help="Nombre del proyecto Compose")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    os.chdir(root)
    backup = args.backup.resolve()
    compose = ["docker", "compose", "-p", args.project]

    manifest_path = backup / "manifest.json"
    if not manifest_path.is_file():
        raise SystemExit(f"No se encuentra {manifest_path}")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    required = {f"{db}.dump" for db in ALL_DATABASES} | {
        "roles.sql", "usnack_reports.archive.gz"
    }
    if manifest.get("format") != 2 or not required.issubset(manifest.get("files", {})):
        raise SystemExit("Respaldo incompleto o formato no compatible.")
    for filename, expected in manifest["files"].items():
        path = backup / filename
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise SystemExit(f"Falta archivo o hash incorrecto: {filename}")

    running = subprocess.check_output(
        compose + ["ps", "--services", "--status", "running"], text=True
    ).split()
    if "postgres" not in running or "mongo" not in running:
        raise SystemExit(
            "Primero inicia las bases vacías con: docker compose up -d postgres mongo"
        )
    wait_for(compose + ["exec", "-T", "postgres", "pg_isready", "-U", "postgres"], "PostgreSQL")
    wait_for(
        compose + ["exec", "-T", "mongo", "mongosh", "--quiet", "--eval",
                   "quit(db.adminCommand({ping:1}).ok ? 0 : 1)"],
        "MongoDB",
    )

    query = (
        "SELECT datname FROM pg_database WHERE datname IN ("
        + ",".join("'" + db + "'" for db in DATABASES)
        + ") ORDER BY datname"
    )
    existing = capture(
        compose + ["exec", "-T", "postgres", "psql", "-U", "postgres",
                   "-d", "postgres", "-Atc", query]
    )
    marker = capture(
        compose + ["exec", "-T", "postgres", "psql", "-U", "postgres",
                   "-d", "postgres", "-Atc",
                   "SELECT to_regclass('public.usnack_bootstrap') IS NOT NULL"]
    )
    if existing or marker == "t":
        raise SystemExit(
            "La base no está vacía; restauración cancelada para proteger datos existentes."
        )

    mongo_check = (
        'mongosh --quiet --username "$MONGO_INITDB_ROOT_USERNAME" '
        '--password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin '
        '--eval \'const d=db.getSiblingDB("usnack_reports"); '
        'const n=d.getCollectionNames().filter(x=>!x.startsWith("system."))'
        '.reduce((s,x)=>s+d[x].countDocuments(),0); print(n);\''
    )
    mongo_count = capture(
        compose + ["exec", "-T", "mongo", "sh", "-ec", mongo_check]
    )
    if mongo_count != "0":
        raise SystemExit("MongoDB usnack_reports contiene datos; restauración cancelada.")

    # The target cluster already has PostgreSQL's built-in superuser role.
    roles_sql = (backup / "roles.sql").read_text(encoding="utf-8")
    roles_sql = "\n".join(
        line for line in roles_sql.splitlines()
        if not re.match(r"^(CREATE ROLE|ALTER ROLE)\s+postgres(?:\s|;)", line, re.IGNORECASE)
    ) + "\n"
    run(compose + ["exec", "-T", "postgres", "psql", "-U", "postgres",
                   "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
        input=roles_sql.encode("utf-8"))

    for database in DATABASES:
        owner = database.removeprefix("usnack_") + "_owner"
        run(compose + ["exec", "-T", "postgres", "createdb", "-U", "postgres",
                       "-O", owner, database])
        with (backup / f"{database}.dump").open("rb") as source:
            run(compose + ["exec", "-T", "postgres", "pg_restore", "-U", "postgres",
                           "--exit-on-error", "-d", database], stdin=source)

    with (backup / "postgres.dump").open("rb") as source:
        run(compose + ["exec", "-T", "postgres", "pg_restore", "-U", "postgres",
                       "--exit-on-error", "-d", "postgres"], stdin=source)

    mongo_restore = (
        'mongorestore --username "$MONGO_INITDB_ROOT_USERNAME" '
        '--password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin '
        '--archive --gzip --drop --nsInclude="usnack_reports.*"'
    )
    with (backup / "usnack_reports.archive.gz").open("rb") as source:
        run(compose + ["exec", "-T", "mongo", "sh", "-ec", mongo_restore], stdin=source)

    print("Restauración completa: seis bases operativas, base de control, roles y MongoDB.")
    print("Ahora inicia la aplicación con: docker compose up -d --build")


if __name__ == "__main__":
    main()

