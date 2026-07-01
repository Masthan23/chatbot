# Company FAQ chatbot (Google Sheets backend)

A lightweight, secure FAQ chatbot. Content owners manage questions and answers directly
in a Google Sheet — no database or admin panel needed. The backend periodically syncs
the sheet into a fast in-memory cache, and the chatbot UI serves answers from that cache.

## How it works

1. Admins add/edit rows in a Google Sheet (id, category, question, answer, active).
2. The backend's sync service reads the sheet via the Google Sheets API on a schedule
   (default every 5 minutes) using a read-only service account, and stores the parsed
   result in memory.
3. The chatbot frontend fetches the cached list from `/api/faqs`, the user clicks a
   question, and the answer renders instantly — no per-click API call to Google.

```
faq-chatbot/
├── server.js                  # app entry point
├── package.json
├── .env.example                # copy to .env and fill in
├── credentials/                 # put your service-account.json here (gitignored)
├── src/
│   ├── services/
│   │   ├── sheetsService.js    # Google Sheets API + row validation/sanitization
│   │   └── cacheService.js     # in-memory store for synced data
│   ├── routes/
│   │   ├── qaRoutes.js         # GET /api/faqs
│   │   └── adminRoutes.js      # POST /api/admin/refresh (protected)
│   ├── middleware/
│   │   ├── security.js         # helmet, CORS, rate limiting
│   │   ├── auth.js             # admin API key check
│   │   └── errorHandler.js
│   └── utils/logger.js
└── public/                      # static frontend (HTML/CSS/JS)
```

## 1. Set up the Google Sheet

Create a sheet with a header row, then one row per Q&A pair starting at row 2:

| A: id | B: category | C: question                  | D: answer                        | E: active |
|-------|-------------|-------------------------------|------------------------------------|-----------|
| 1     | IT          | How do I reset my password?   | Go to portal.company.com/reset...  | yes       |
| 2     | HR          | How many vacation days do I get? | Full-time employees get 20 days/year. | yes  |

`active` can be left blank (defaults to "yes") or set to `no` to hide an entry without deleting it.

## 2. Create a Google Cloud service account

1. Go to console.cloud.google.com and create (or pick) a project.
2. Enable the **Google Sheets API** for that project.
3. Go to **IAM & Admin → Service Accounts → Create Service Account**. No project roles needed.
4. Open the new service account → **Keys → Add Key → Create new key → JSON**. This downloads a JSON file.
5. Save that file as `credentials/service-account.json` in this project (already gitignored).
6. Open your Google Sheet → **Share** → paste the service account's email address
   (looks like `xxx@xxx.iam.gserviceaccount.com`) → give it **Viewer** access only.
   Never give it Editor access — the backend only needs to read.

## 3. Configure environment variables

```bash
cp .env.example .env
```

Fill in `.env`:
- `SPREADSHEET_ID` — from the sheet's URL: `docs.google.com/spreadsheets/d/THIS_PART/edit`
- `SHEET_RANGE` — defaults to `Sheet1!A2:E` (adjust the tab name/range if yours differs)
- `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` — defaults to `./credentials/service-account.json`
- `ADMIN_API_KEY` — generate one with `openssl rand -hex 32`, used to protect the manual refresh endpoint
- `ALLOWED_ORIGIN` — the URL your chatbot will be served from (CORS allowlist)

## 4. Install and run

```bash
npm install
npm start
```

Visit `http://localhost:3000`. The first sync runs on startup, then every
`SYNC_INTERVAL_MINUTES` after that.

To force an immediate refresh (e.g. after editing the sheet):
```bash
curl -X POST http://localhost:3000/api/admin/refresh \
  -H "x-api-key: YOUR_ADMIN_API_KEY"
```

## Security measures included

- **Least-privilege access**: the service account only has read access to the sheet.
- **Secrets stay out of code**: the service account key and admin API key are loaded
  from environment/files that are gitignored, never hardcoded.
- **Input sanitization**: every cell pulled from the sheet is stripped of HTML before
  being cached, and the frontend renders everything as plain text (`textContent`, not
  `innerHTML`) — two independent layers of XSS protection.
- **Row validation**: malformed rows (missing id/question/answer) are skipped and logged
  instead of crashing the sync or serving broken entries.
- **Rate limiting**: all `/api` routes are capped (60 requests/minute by default) to
  resist abuse and basic DoS attempts.
- **Security headers**: `helmet` sets a Content-Security-Policy and other standard
  protective headers.
- **CORS allowlist**: only the configured `ALLOWED_ORIGIN` can call the API.
- **Protected admin action**: the manual refresh endpoint requires a secret API key
  header — without it, no one can trigger arbitrary syncs.
- **No leaked internals**: errors are logged server-side but only a generic message
  is ever returned to the client.

## Going to production

This starter is intentionally minimal so you can see every moving part. Before
rolling it out company-wide:

- **Put it behind HTTPS.** Run it behind a reverse proxy (nginx, Caddy) or a managed
  load balancer that terminates TLS — this app itself serves plain HTTP.
- **Replace the API-key admin auth with real SSO** (Azure AD, Okta, Google Workspace
  via OAuth2/OIDC) if more than one trusted person needs to trigger refreshes, so you
  get individual accountability instead of a single shared secret.
- **Run it as a managed process**, not `node server.js` directly — use a process
  manager (pm2, systemd) or deploy it as a container/serverless function so it
  restarts automatically on crash.
- **Centralize logs** (CloudWatch, Azure Monitor, Datadog, etc.) instead of relying on
  console output, and set up alerting on repeated sync failures or spikes in 401/429s.
- **Rotate the service account key and admin API key periodically**, and immediately
  if either is ever exposed.
- **Restrict sheet edit access** in Google Workspace to only your designated content
  owners — Google's built-in version history then doubles as your audit trail for
  content changes.

## Customizing

- **Categories/filtering**: the frontend already supports search; you can group by
  `category` in the UI if your FAQ list grows large.
- **Faster sync**: lower `SYNC_INTERVAL_MINUTES`, or call `/api/admin/refresh` from a
  Google Apps Script `onEdit` trigger so changes show up within seconds instead of
  waiting for the next scheduled pull.
- **Different spreadsheet platform**: swap `sheetsService.js` for the Microsoft Graph
  API if you'd rather use Excel/Office 365 — the rest of the app (cache, routes,
  frontend) stays the same.
