#!/usr/bin/env bash
# Launch day: delete every player and everything they made, so the game starts empty.
# Keeps the words, their translations, the schedule, and the admin sign-ins and audit log.
#
# Run as root on the server, with the stack up:   ./wipe-players.sh
# It makes a backup first (backup.sh), then asks you to type the domain. The api is down for a few seconds.
# RevenueCat customers aren't touched: delete the test customers in its dashboard.
set -euo pipefail
cd "$(dirname "$0")"

psql() { docker compose exec -T db psql -v ON_ERROR_STOP=1 -U eyespeeled -d eyespeeled "$@"; }

domain=$(sed -n 's/^API_DOMAIN=//p' .env | tail -1 | tr -d '\r')
: "${domain:?API_DOMAIN is not set in .env}"

echo "About to delete ALL players on $domain:"
psql -c 'SELECT (SELECT count(*) FROM users) AS players, (SELECT count(*) FROM submissions) AS photos,
  (SELECT count(*) FROM reports) AS reports, (SELECT count(*) FROM bug_reports) AS bug_reports' </dev/null  # or it would swallow the answer typed below
read -r -p "Type $domain to go on: " answer
[[ "$answer" == "$domain" ]] || { echo "Cancelled, nothing was changed."; exit 1; }

echo "Backing up first..."
bash ./backup.sh

# Stopped, so no photo or sign-in lands halfway. Started again even if something below fails.
trap 'docker compose start api' EXIT
docker compose stop api

psql <<'SQL'
BEGIN;
-- Rows that outlive a player on purpose (reports, bug reports, held usernames), then the players;
-- their photos, friends, tokens and settings go with them (ON DELETE CASCADE).
DELETE FROM reports;
DELETE FROM bug_reports;
DELETE FROM username_holds;
DELETE FROM push_tickets;
DELETE FROM used_nonces;
DELETE FROM users;
COMMIT;
SELECT (SELECT count(*) FROM users) AS players, (SELECT count(*) FROM submissions) AS photos,
  (SELECT count(*) FROM words) AS words_kept, (SELECT count(*) FROM month_groups) AS schedule_kept;
SQL

docker compose run --rm -T --no-deps --entrypoint sh api -c 'rm -rf /data/uploads && mkdir -p /data/uploads'
echo "Done. Players and photos are gone; the backup from just now is the only copy."
