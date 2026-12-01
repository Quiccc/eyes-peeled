#!/usr/bin/env bash
# One-time: give the API its own Postgres login that is NOT a superuser (security-report.md F30).
#
# The official postgres image makes POSTGRES_USER (eyespeeled) a superuser. The API then could, through
# any future SQL injection, read everything, create roles, or run shell commands (COPY ... TO PROGRAM).
# This creates eyespeeled_app, which owns the app's tables (so migrations still run at startup) but has
# no superuser, role, database or replication rights. eyespeeled stays for backups and admin work.
#
# Run as root from this folder, with the stack up:
#   DB_APP_PASSWORD=$(openssl rand -hex 32) ./db-app-role.sh
# then add to deploy/.env:
#   DB_APP_USER=eyespeeled_app
#   DB_APP_PASSWORD=<the same value>
# and restart the api: docker compose up -d --force-recreate --no-deps api
set -euo pipefail
cd "$(dirname "$0")"
: "${DB_APP_PASSWORD:?set DB_APP_PASSWORD (e.g. openssl rand -hex 32)}"
if [[ ! "$DB_APP_PASSWORD" =~ ^[A-Za-z0-9]{32,}$ ]]; then
  echo "DB_APP_PASSWORD must be 32+ letters/digits (it goes into a URL)" >&2
  exit 1
fi

docker compose exec -T db psql -v ON_ERROR_STOP=1 -v pw="$DB_APP_PASSWORD" -U eyespeeled -d eyespeeled <<'SQL'
SELECT format('CREATE ROLE eyespeeled_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eyespeeled_app') \gexec
SELECT format('ALTER ROLE eyespeeled_app PASSWORD %L', :'pw') \gexec

-- The app's database, schemas and tables now belong to the app role (their sequences move with them).
ALTER DATABASE eyespeeled OWNER TO eyespeeled_app;
ALTER SCHEMA public OWNER TO eyespeeled_app;
DO $$
DECLARE r record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'drizzle') THEN
    EXECUTE 'ALTER SCHEMA drizzle OWNER TO eyespeeled_app';
  END IF;
  FOR r IN SELECT schemaname, tablename FROM pg_tables WHERE schemaname IN ('public', 'drizzle') LOOP
    EXECUTE format('ALTER TABLE %I.%I OWNER TO eyespeeled_app', r.schemaname, r.tablename);
  END LOOP;
END $$;

SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls FROM pg_roles WHERE rolname LIKE 'eyespeeled%';
SQL
echo "Done. Now set DB_APP_USER and DB_APP_PASSWORD in deploy/.env and recreate the api container."
