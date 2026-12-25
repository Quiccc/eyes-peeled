# Eyes Peeled API

The Express 5 + Drizzle backend that implements [`docs/api-contract.md`](../docs/api-contract.md). Response types come straight from the app's [`mobile/src/api/types.ts`](../mobile/src/api/types.ts), so the two can't drift apart.

## Run it locally

```bash
cd server
npm install
cp .env.example .env      # works as-is for local dev
npm run dev               # http://localhost:4000, restarts on save
```

You don't need Docker or a Postgres install. With `DATABASE_URL` empty, the server uses **PGlite** (Postgres running inside Node) and keeps its data in `server/data/db`. Delete `server/data/` to start fresh. Migrations run and the word pool is seeded on every start.

Photos are checked by a **stub** that accepts about 60% of them until you set `ANTHROPIC_API_KEY` in `.env`. Then each photo is sent to Claude (`VERIFY_MODEL`, default `claude-haiku-5-5`), which answers whether a real example of the word is in it and how sure it is.

**Languages.** The API answers in the app's language (`Accept-Language`; the list is `Locale` in `mobile/src/api/types.ts`). Word names come from each word's translations, edited in the admin panel (Words → Languages); Claude always checks photos against the English label. With `ANTHROPIC_API_KEY` set, new words are translated by Claude when they're added (`TRANSLATE_MODEL`, default `claude-opus-5-5`), and **Auto-translate missing** fills the gaps for older ones. Player-facing error and verdict messages are translated in `src/i18n/messages.ts`.

### Point the app at it

In the app's `mobile/.env.local`:

```
EXPO_PUBLIC_USE_MOCK_API=false
EXPO_PUBLIC_API_URL=http://192.168.1.20:4000   # your computer's LAN IP (phone); 10.0.2.2 on the Android emulator
EXPO_PUBLIC_DEV_LOGIN=alex                     # sign in as test user "alex", no Apple/Google needed
```

Also set `PUBLIC_BASE_URL` in `server/.env` to that same URL, so photo links work on the phone. Restart `npx expo start` after changing env vars.

### Try it with curl

```bash
curl -X POST localhost:4000/auth/signin -H "Content-Type: application/json" \
  -d '{"provider":"google","idToken":"dev:alex"}'
curl localhost:4000/daily -H "Authorization: Bearer <accessToken>"
```

## Scripts

| | |
|---|---|
| `npm run dev` | Start with reload on save |
| `npm start` | Start without reload |
| `npm test` | Vitest + supertest on an in-memory database |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:generate -- --name <change>` | After editing `src/db/schema.ts`, write a new migration to `drizzle/` and commit it |

## Layout

```
src/
  index.ts        startup: env, database, seed, re-check pending photos, listen
  app.ts          Express app: middleware + routes (tests use this directly)
  env.ts          every setting, validated (see .env.example)
  db/             schema.ts (tables) and client.ts (PGlite or Postgres)
  auth/           Apple / Google / dev sign-in, access + refresh tokens
  domain/         fixed value sets (difficulties, statuses, report reasons) used by schema, validation and admin
  dto/admin.ts    /admin/* response types, imported by the admin panel
  lib/            errors, validation (ids, months, dates), game-day date math (per release wave), presenters, SQL helpers
  middleware/     auth (players), admin (ADMIN_TOKEN), app version
  routes/         thin HTTP layer: parse the request, call a service, send the result
    admin/        moderation.ts and panel.ts (schedule, words, stats)
  services/       all game logic, one concern per file:
                  users / account, daily-words / schedule / words,
                  submissions + verification (the verdict worker), scoring, leaderboard, profile,
                  relationships / friend-requests / feed / search, moderation, revenuecat,
                  verifier + claude-verifier (the photo check), storage, queue
  seed/words.ts   the starting word pool (any physical object works)
admin/            the admin panel (Vite + React), see admin/README.md
drizzle/          SQL migrations (generated, committed)
test/
```

## How it works

- **Tokens:** the access token is a JWT valid for 15 min. The refresh token is opaque, valid for 60 days, and stored only as a hash. Each `/auth/refresh` replaces it with a new one.
- **Daily words:** plan them ahead in the [admin panel](admin/README.md) (Schedule → "Fill empty slots", then change any future day). A day nobody planned gets its words picked on its first request. Picks use only enabled words, take words not used within three months first, and otherwise the one used longest ago. The starting pool has 92 words per difficulty, so a word comes back after about three months. Set `AUTO_SCHEDULE=true` to fill next month automatically during the first week.
- **Replacing the live words:** change `src/seed/words.ts` and `src/seed/word-translations.ts`, deploy, then run `scripts/replace-words.ts` in the api container (usage at the top of the file). It retires every other word and plans the named months again, and only shows what it would do until you add `--yes`. Do it before any region starts the first month (22:00 UTC the day before).
- **Thresholds:** a photo passes when Claude finds the word with confidence at least `VERIFY_MIN_CONFIDENCE` (default 0.7), or the word's own threshold when one is set (admin panel → Words). Photos of screens or printed pictures don't count, and text in the photo is ignored. If Claude refuses to judge a photo, it counts as not found. If the API is down or times out, the photo is marked `error` and doesn't use up a try.
- **Suspicious finds:** Claude also says what the photo looks like (live, screen, print, internet or stock, edited, unsure). That never changes the verdict. A find that passes but isn't a live photo, passes within 0.1 of its threshold, or whose device check failed gets an `auto_flag` report with no reporter. It shows up in the admin panel under Moderation → Auto flags, where the admin can reject the find or keep it (`src/services/auto-flags.ts`).
- **Device checks (attestation):** every photo upload proves it came from the real app on a real device, bound to the exact photo bytes and the word: a Play Integrity token on Android, an App Attest assertion on iOS (`src/services/attestation.ts`, the "Upload attestation" section of `docs/api-contract.md`). `ATTESTATION_MODE=log` (the default) records `verified`, `verified_weak`, `missing` or `failed` on each photo and flags finds that failed. `verified_weak` is an Android phone that passed only Google's basic device check, not the hardware-backed one that rooted phones can't fake, or that has an app not from Play able to record or control the screen. It's accepted even with `enforce`, but its finds are flagged. The screen-app signal needs "App access risk" turned on in Play Console → App integrity → Responses. `enforce` refuses every upload that isn't verified with `403 attestation_failed`, before the photo is stored or checked. `off` skips the check. Android needs `PLAY_INTEGRITY_SA_JSON`: a service-account key (base64), whose Cloud project is linked to the app in Play Console → App integrity. iOS keys are checked against Apple's App Attest root, which is pinned in the code.
- **Testing the photo check:** put real photos in `server/eval-photos/<word>/{match,near-miss,screen}/` (git ignores the folder) and run `npm run eval:photos`. Each photo is resized like the app does and judged by the same code the server uses. The script prints each verdict, the errors at thresholds 0.5–0.9 with a suggested `VERIFY_MIN_CONFIDENCE`, and the cost per photo and per day (`--players N`, default 1000). Options: `--model`, `--concurrency`, `--price-in`/`--price-out` ($ per million tokens). Raw results go to `eval-photos/results-<time>.json`. Needs `ANTHROPIC_API_KEY`.
- **Photos:** each upload is first re-encoded with sharp (non-images refused, EXIF/GPS dropped, at most 1280px; avatars 512px), then saved and checked by the verifier, two at a time. A player can have 2 photos waiting at once; photos the verifier couldn't check are deleted and capped at 20 a day; all checks together are capped by `VERIFY_DAILY_BUDGET` per 24 hours (default 5000). If the verdict takes longer than 8 s, the app gets `pending` and polls. Pending photos left over from a restart are checked again at startup.
- **Image URLs:** these are signed and expire after 1 h. Files live in `server/data/uploads`. Moving to S3/R2 only means implementing the interface in `services/storage.ts`.
- **Admin** (needs `ADMIN_TOKEN`; anything wrong = 404). Use the [admin panel](admin/README.md) at `/admin-panel/`. It signs in with `POST /admin/session { token, code? }` (`code` = the current authenticator code when `ADMIN_TOTP_SECRET` is set; `npm run admin:totp` makes a secret), which returns `{ sessionToken, expiresAt }`: a 12-hour session, ended early by `POST /admin/session/end`. Send `Authorization: Bearer <sessionToken>`. Without `ADMIN_TOTP_SECRET`, `Bearer <ADMIN_TOKEN>` also works, for scripts. Every non-GET admin call is logged in `admin_actions`:
  - Moderation: `GET /admin/reports?status=open|dismissed|actioned&kind=all|disputed|photo|player&reason=&order=newest|oldest&before=&offset=` (grouped by photo or player, 50 per page; `newest` pages with `before`, `oldest` with `offset`), `GET /admin/reports/counts?status=` (groups per kind, for the tabs), `POST /admin/report-groups/close` `{ submissionId | userId, outcome }`, `POST /admin/submissions/:id/remove`, `POST /admin/submissions/:id/unhide`, `POST /admin/submissions/:id/review` `{ decision: accept|reject|keep }`, `POST /admin/users/:id/remove-avatar`, `POST /admin/users/:id/ban`, `POST /admin/users/:id/unban`. Removing, banning and reviewing close the matching reports. Report alert emails need `SMTP_URL`, `MAIL_FROM` and `REPORT_ALERT_TO`.
  - Dashboard: `GET /admin/summary` (exact counts: open report groups and the oldest one's age, open bugs, what every region plays today (date, group, words), empty slots in the next 14 days, the last 7 days, players).
  - Players: `GET /admin/players?q=&filter=all|banned|premium|reported&offset=` (newest first, 50 per page; `q` is part of a username or name, or a whole player id), `GET /admin/players/:id` (stats, report counts, last 30 photos), `POST /admin/users/:id/reset-username` (the app makes them pick a new one; the old name is held for 30 days).
  - Schedule: `GET /admin/schedule?month=YYYY-MM` (the month's word groups, with the date each region plays them and how many are playing each today), `POST /admin/schedule { month }` (fills empty places only), `PUT /admin/schedule/:month/:slot/:difficulty { wordId }` (only groups no wave has reached)
  - Words: `GET /admin/words`, `POST /admin/words { label, difficulty }`, `PATCH /admin/words/:id { enabled?, minConfidence? }`
  - `GET /admin/stats?from&to`, `GET /admin/check`
- **RevenueCat:** in dev with no `REVENUECAT_SECRET_KEY`, `POST /me/purchases/sync` grants Premium. The webhook is at `POST /webhooks/revenuecat`; set the same `Authorization` value in RevenueCat as `REVENUECAT_WEBHOOK_AUTH`.

## Before production

Deploying to a VPS (Docker Compose with Postgres and Caddy for HTTPS) is covered step by step in [`deploy/README.md`](../deploy/README.md).

- Use a real Postgres (`DATABASE_URL`), long random secrets, `NODE_ENV=production` (this turns dev login off), and HTTPS.
- With `NODE_ENV=production` the server refuses to start if `ANTHROPIC_API_KEY`, `REVENUECAT_SECRET_KEY` or `REVENUECAT_WEBHOOK_AUTH` is missing, or if a secret is still a `change-me` placeholder from `.env.example`.
- Behind a proxy, set `TRUST_PROXY` (e.g. `1`) so rate limits see each client's IP. Per IP per minute, `/auth/*` and `/attest/*` allow 60 requests, `/files/*` (photos) 3000, and everything else 600.
- Set `GOOGLE_WEB_CLIENT_ID`, the RevenueCat keys, `ADMIN_TOKEN` and `MIN_APP_VERSION`.
- Set `PLAY_INTEGRITY_SA_JSON`. Once the store builds that send attestation are confirmed to verify, switch `ATTESTATION_MODE` to `enforce` and raise `MIN_APP_VERSION` at the same time.
- Set `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` (a key with Sign in with Apple enabled). Without them, deleting an Apple account doesn't revoke its Apple token, which App Review requires.
- Logs are JSON lines from pino (`LOG_LEVEL`, default `info`). Every response has an `x-request-id` header that also appears in its log lines.
- Photos are stored on local disk under `DATA_DIR`. That's fine on a single VPS with a volume and backups; implement the `Storage` interface in `src/services/storage.ts` for S3/R2 if you ever run more than one instance.
