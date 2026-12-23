# Deploying the server to a VPS

One machine runs three Docker containers:
- **api**: the Express server, built from `server/Dockerfile`. It also serves the admin panel.
- **db**: Postgres 17. Its data lives in the `pgdata` volume.
- **caddy**: HTTPS on ports 80/443, with automatic Let's Encrypt certificates.

Uploaded photos live in the `uploads` volume, so a single VPS doesn't need S3.

## Try it locally first
Docker Desktop (Windows/macOS) can run the same stack with no VPS and no DNS:
1. `cp .env.example .env`, then set `API_DOMAIN=localhost`. Caddy signs its own certificate for localhost. Fill every `change-me` with random hex. Use made-up values for the RevenueCat keys; they only need to be non-empty to start. Use a real `ANTHROPIC_API_KEY` only if you want photo checks to work.
2. Run `docker compose up --build`. The api log should show `database: postgres`.
3. `curl -k https://localhost/health` should return `{"ok":true}`. Log in at `https://localhost/admin-panel/` with `ADMIN_TOKEN` and schedule a word.
4. Run `docker compose restart api`. Migrations and the seed run again and must not fail or create duplicates.
5. Test a backup and restore from Git Bash: `BACKUP_DIR=./backups-test bash backup.sh`, then run the **Restore** commands below with `./backups-test/...` paths. The scheduled word should still be there.
6. Run `docker compose down -v` to remove everything, then delete `backups-test/`.

## First setup
1. **The VPS.** Any Linux box with 1 vCPU, 1–2 GB RAM and 20 GB disk is enough to start. Install Docker by following https://docs.docker.com/engine/install/. The compose plugin is included.
2. **DNS.** Create an `A` record (and `AAAA` if you have IPv6) for your API domain, e.g. `api.eyespeeled.app`, pointing to the VPS IP.
3. **Firewall.** Allow only SSH and web traffic:
   ```sh
   ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable
   ```
4. **Code.**
   ```sh
   git clone <repo> /opt/eyespeeled
   cd /opt/eyespeeled/deploy
   ```
5. **Secrets.** Run `cp .env.example .env`. Fill in every `change-me` with `openssl rand -hex 32`, and use your real `ANTHROPIC_API_KEY`. The server refuses to start while a placeholder is left, or while `ADMIN_TOKEN` or `REVENUECAT_WEBHOOK_AUTH` is shorter than 32 characters.
6. **Start.**
   ```sh
   docker compose up -d --build
   ```
   Migrations and the word seed run automatically when the api container starts.
7. **Check.** `curl https://<API_DOMAIN>/health` should return `{"ok":true}`. The admin panel is at `https://<API_DOMAIN>/admin-panel/`.
8. **Point the apps and services at it:**
   - Set `EXPO_PUBLIC_API_URL=https://<API_DOMAIN>` for EAS production builds.
   - Set the RevenueCat webhook to `https://<API_DOMAIN>/webhooks/revenuecat`, with the Authorization header equal to `REVENUECAT_WEBHOOK_AUTH`.

## Invite links

`https://<SITE_DOMAIN>/add/<username>` opens the app on that player's profile when it's installed, and `deploy/site/add.html` (with store links) when it isn't. For the phone to hand the link to the app, fill in the two verification files in `deploy/site/.well-known/` (the values are public, so they're committed):

- `apple-app-site-association`: replace `APPLE_TEAM_ID` with the Apple Developer Team ID (developer.apple.com → Membership).
- `assetlinks.json`: replace the two placeholders with the SHA-256 certificate fingerprints from Play Console → App integrity → App signing: the **app signing key** (Play-installed builds) and the **upload key** (builds you install yourself).

Check after deploying: `curl -i https://<SITE_DOMAIN>/.well-known/assetlinks.json` must answer 200 with `Content-Type: application/json` and no redirect. iOS reads the file when the app is installed or updated.

## Hardening (one-time, recommended)
These close findings from the security review (`security-report.md`, kept out of git).
- **Database login for the api (F30).** The `eyespeeled` login is a Postgres superuser. Give the api its own login that isn't one:
  ```sh
  cd /opt/eyespeeled/deploy
  P=$(openssl rand -hex 32); DB_APP_PASSWORD=$P ./db-app-role.sh
  printf 'DB_APP_USER=eyespeeled_app
DB_APP_PASSWORD=%s
' "$P" >> .env
  docker compose up -d --force-recreate --no-deps api
  ```
  The api still runs migrations at startup (it owns the tables), but can't create roles or run shell commands through the database. Backups and restores keep using `eyespeeled`.
- **Admin second factor (F26).** Run `npm run admin:totp` in `server/` on your PC. Add the secret to an authenticator app (or turn the `otpauth://` link into a QR code), put `ADMIN_TOTP_SECRET=<secret>` in `.env`, then `docker compose up -d --force-recreate --no-deps api`. The panel then asks for the current code next to `ADMIN_TOKEN`, a sign-in lasts 12 hours, *Sign out* ends it on the server, and the bare `ADMIN_TOKEN` no longer works on its own. Keep the secret offline too (like the backup key). Every change made through the admin API is logged in the `admin_actions` table (`docker compose exec db psql -U eyespeeled -d eyespeeled -c 'SELECT created_at, ip, method, path, status FROM admin_actions ORDER BY created_at DESC LIMIT 50'`).
- **Admin from your IP only.** If your IP is fixed, also set `ADMIN_ALLOWED_IPS` in `.env` (space-separated IPs/CIDRs), then `docker compose up -d --force-recreate caddy`. Everyone else gets a 404 on `/admin` and `/admin-panel`.
- **Expo push security (F34).** expo.dev → account settings → Access tokens → turn on *enhanced push security*, create a robot token, put it in `EXPO_ACCESS_TOKEN`, recreate the api.
- **Files.** `chmod 600 .env` and `chmod 700 /var/backups/eyespeeled` (new backups are created root-only).

## What the api container gets
`docker-compose.yml` lists every setting the api reads and takes each from `.env`; the api doesn't get the whole file. A new server setting needs a line in the api's `environment:` block too. Check with `docker compose config api`.

Images are pinned by digest. Dependabot proposes new digests each week as pull requests; merge them and deploy as usual to take base-image security fixes.

## Updating
```sh
cd /opt/eyespeeled && git pull && cd deploy && docker compose up -d --build
```
From a Windows PC, `deploy.ps1` does the same without a git checkout on the server: it uploads a commit, rebuilds, restarts and checks `/health`.
```powershell
$env:EYESPEELED_VPS = 'root@<VPS IP>'   # keep the address out of this public repo
.\deploy\deploy.ps1 -Backup            # -Backup: when the deploy has new migrations
```

The api container restarts. On SIGTERM it finishes in-flight photo checks first; anything still pending is re-checked on the next start.

## Logs
```sh
docker compose logs -f api      # JSON lines; every response has an x-request-id header you can search for
docker compose logs -f caddy
```

## Backups
`backup.sh` saves a Postgres dump and a tar of the photos to `/var/backups/eyespeeled`, keeping 14 days:
```sh
chmod +x backup.sh
crontab -e   # add: 15 3 * * * /opt/eyespeeled/deploy/backup.sh >> /var/log/eyespeeled-backup.log 2>&1
```
Backup files are readable by root only. Two optional settings in `.env` make them safer:
- `BACKUP_AGE_RECIPIENT`: encrypt every backup with [age](https://github.com/FiloSottile/age) (`apt install age`). Create the key pair on **your own computer** (`age-keygen -o eyespeeled-backup.key`), put only the public key (`age1…`) here, and keep the private key off the server.
- `BACKUP_RCLONE_REMOTE`: also copy each backup off the server with [rclone](https://rclone.org) (`apt install rclone`, then `rclone config`), e.g. `b2:eyespeeled-backups`. A backup kept on the same disk doesn't protect against losing the disk.

**Restore** (test this once before launch):
```sh
docker compose stop api
docker compose exec -T db pg_restore -U eyespeeled -d eyespeeled --clean --if-exists < /var/backups/eyespeeled/db-<stamp>.dump
# encrypted backups: age -d -i eyespeeled-backup.key db-<stamp>.dump.age | docker compose exec -T db pg_restore ...
docker compose run --rm -T --entrypoint tar api -C /data -xzf - < /var/backups/eyespeeled/uploads-<stamp>.tar.gz
docker compose start api
```
If the api uses its own login (see Hardening), run `./db-app-role.sh` again after a restore so it owns the restored tables.

## Launch day: remove the test players
`bash wipe-players.sh` deletes every player, photo, report, bug report and reserved username, and keeps the words, translations, schedule and admin log. It shows the counts, asks you to type the API domain, and makes a backup before it deletes anything. Delete the test customers in RevenueCat yourself, and recreate the store reviewers' account afterwards.

## Limits
Run **one** api container. The photo-check queue, the rate limits and the uploads folder are all local to the process. Scaling out would need a shared queue, a shared rate-limit store and object storage for photos.
