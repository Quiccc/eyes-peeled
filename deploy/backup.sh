#!/usr/bin/env bash
# Nightly backup: Postgres dump + uploaded photos. Keeps 14 days.
# Cron (as root):  15 3 * * * /opt/eyespeeled/deploy/backup.sh >> /var/log/eyespeeled-backup.log 2>&1
#
# Optional, read from deploy/.env (see deploy/README.md):
#   BACKUP_AGE_RECIPIENT  an `age` public key (age1...): backups are encrypted to it, and only the
#                         matching private key (kept OFF this server) can restore them.
#   BACKUP_RCLONE_REMOTE  an rclone destination (e.g. b2:eyespeeled-backups): each backup is also
#                         copied off the server, so a lost or compromised VPS doesn't take them along.
set -euo pipefail
# Backups hold every player's data: readable by root only.
umask 077

DEST=${BACKUP_DIR:-/var/backups/eyespeeled}
KEEP_DAYS=${KEEP_DAYS:-14}
cd "$(dirname "$0")"
if [[ -f .env ]]; then
  BACKUP_AGE_RECIPIENT=${BACKUP_AGE_RECIPIENT:-$(sed -n 's/^BACKUP_AGE_RECIPIENT=//p' .env | tail -1)}
  BACKUP_RCLONE_REMOTE=${BACKUP_RCLONE_REMOTE:-$(sed -n 's/^BACKUP_RCLONE_REMOTE=//p' .env | tail -1)}
fi
mkdir -p "$DEST"
chmod 700 "$DEST"
stamp=$(date -u +%Y%m%dT%H%M%SZ)

# Encrypt on the way to disk when a recipient is set; otherwise write as is.
store() {
  if [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]]; then
    age -r "$BACKUP_AGE_RECIPIENT" -o "$1.age"
  else
    cat > "$1"
  fi
}

docker compose exec -T db pg_dump -U eyespeeled -d eyespeeled --format=custom | store "$DEST/db-$stamp.dump"
# The server creates uploads/ on the first photo; make sure it exists so a fresh install backs up too.
docker compose exec -T api sh -c 'mkdir -p /data/uploads && tar -C /data -czf - uploads' | store "$DEST/uploads-$stamp.tar.gz"

if [[ -n "${BACKUP_RCLONE_REMOTE:-}" ]]; then
  rclone copy "$DEST" "$BACKUP_RCLONE_REMOTE" --include "*-$stamp.*"
  rclone delete "$BACKUP_RCLONE_REMOTE" --min-age "${KEEP_DAYS}d"
fi

find "$DEST" -type f -mtime +"$KEEP_DAYS" -delete
echo "$(date -u) backup ok: $DEST/*-$stamp.*${BACKUP_RCLONE_REMOTE:+ (+ $BACKUP_RCLONE_REMOTE)}"
