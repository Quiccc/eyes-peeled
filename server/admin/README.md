# Eyes Peeled admin panel

A small React web app for running the game. It talks only to the server's `/admin/*` API and signs in
with the server's `ADMIN_TOKEN`.

| Page | What it does |
|---|---|
| **Dashboard** | The start page: open reports (and how old the oldest is), open bugs, empty word slots in the next 14 days, today's words, the last 7 days and player counts. |
| **Schedule** | A month at a time: fill empty days, change any future day's word. Today and past days are locked. |
| **Words** | Add any object as a word, retire words (enabled off), set a per-word pass threshold. |
| **Moderation** | Reports with the photo: resolve, remove the photo, ban or unban the user. |
| **Bugs** | Bugs players reported from the app, with screenshot and device details: close or reopen. |
| **Players** | Search players by username, name or id; see a player's finds, points, reports and recent photos; ban or unban, reset the username, remove the picture or a photo. |
| **Stats** | Per day and word: attempts, finds, pass rate, finders. Low pass rates point to unfair words. |

## Run it

Set `ADMIN_TOKEN` in `server/.env` (any long random string) and start the server first.

```bash
cd server/admin
npm install
npm run dev          # http://localhost:5174/admin-panel/ , proxies /admin/* to http://localhost:4000
```

Use `API_URL=http://localhost:4123 npm run dev` if the server runs elsewhere.

## Ship it

```bash
npm run build        # typecheck + build to admin/dist
```

The server serves `admin/dist` at `/admin-panel/` (same origin as the API, no CORS). Change the folder
with `ADMIN_PANEL_DIR` in `server/.env`. Signing in takes `ADMIN_TOKEN` plus, when the server has
`ADMIN_TOTP_SECRET`, the current code from an authenticator app. The panel keeps only the 12-hour session
token it gets back, in the browser tab's `sessionStorage`; it is gone when the tab closes, and *Sign out*
ends it on the server. Only use the panel over HTTPS in production.
