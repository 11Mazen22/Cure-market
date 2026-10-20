# Local Development Guide

Status: Phase 2 — Isolated Local Development Foundation. This supersedes any
older setup notes that describe production fallbacks (e.g. the relevant
`PROJECT_HANDBOOK.md` sections, which predate the Phase 1F quarantine).

This guide explains how to prepare and run this repository locally after the
Phase 1F credential quarantine. The default setup requires no production
credentials; the 2026-10-18 operator-authorized local test exception uses only
the public anon key.

## Golden rules

- Never copy production **secrets** (service_role key, database URLs/passwords,
  Resend/Twilio keys, third-party API keys) into this repository or any local
  `.env*` file. The Supabase anon/publishable key is a public client key — see
  the local test exception below.
- The original production environment files are quarantined at
  `C:\Users\mazen\AppData\Local\WhiteTemplate-Quarantine\20261017-035821\`
  (with a SHA-256 manifest). Do not restore or copy them back.
- Do not wire the old Resend/Twilio accounts, the former MapTiler key, or the
  production Google Apps Script deployment into local configuration.
- Browsing/read-mostly local testing against the business Supabase project is
  the one operator-authorized exception (2026-10-18, public anon key only) —
  see "Local environment files" for the write-risk warning.
- Integrations are disabled by default and fail closed: a blank variable
  disables the integration, and nothing fabricates success.
- Do not run database migrations, `supabase start`, or edge-function deploys
  until a later phase is explicitly authorized.

## Repository layout

| Path | Description |
| --- | --- |
| `apps/shopper-web` | Customer-facing web storefront (Vite + React) |
| `apps/shopper-native` | Mobile shopper/courier app (Expo / React Native) |
| `apps/api` | NestJS backend (driver document uploads, notification worker) |
| `supabase/functions` | Edge functions invoked by the apps or by schedules |
| `supabase/migrations` | Database schema migrations (not applied in Phase 2) |
| `.env.example` (per app) | Placeholder configuration templates; copy to the gitignored `.env.local` / `.env` |

## Local environment files

The sanitized template ships **no live** env files; each app includes a
placeholder `.env.example` that is safe to commit. `.gitignore` matches `.env` /
`.env.local` at any depth, so a local file cannot be committed or exported with
the template.

Local test enablement (2026-10-18, operator request): two gitignored files were
added so the apps can boot and be smoke-tested against the authorized Supabase
project.

| File | Purpose |
| --- | --- |
| `apps/shopper-web/.env.local` | Web: localhost API base; Supabase URL + **public anon key** for the authorized project; MapTiler / Web3Forms / Sheets / telemetry blank |
| `apps/shopper-native/.env.local` | Native: same Supabase URL + public anon key; MapTiler blank; push notifications off; `EXPO_PUBLIC_APP_LINK_BASE` neutral placeholder |
| `apps/api/.env` | **Not provisioned** — the API needs a reachable Postgres and its own credentials |

The anon key is delivered to every client bundle by design and is restricted by
RLS; it is not a secret. Never put the `service_role` key, database credentials,
or third-party API secrets in a local env file.

> **Live-data warning.** These files point at the live business project.
> Browsing, catalog reads, and signing in behave normally, but any submission
> (orders, signups, reviews) writes real data. Staging is still missing
> (`B-02`) — use the live project for read-mostly smoke tests only.

Vite loads `apps/shopper-web/.env.local` automatically (no custom `envDir`),
for both `vite` (dev) and `vite build`. Expo loads
`apps/shopper-native/.env.local` through its standard env mechanism. The NestJS
API would read `apps/api/.env` if it were provisioned.

## Disabled-by-default integrations

| Integration | Switch | Default | Behavior when unconfigured |
| --- | --- | --- | --- |
| MapTiler (web) | `VITE_MAPTILER_KEY` | blank | Autocomplete shows a "disabled" hint; checkout street geocoding returns early and the flat delivery fee applies |
| MapTiler (native) | `EXPO_PUBLIC_MAPTILER_KEY` | blank | Map shows an unavailable notice; suggestions return `[]`; geocoding returns `null` (manual address entry only) |
| Web3Forms (special orders) | `VITE_WEB3FORMS_ACCESS_KEY` | blank | Form shows a disabled banner; submit is blocked before any network call |
| Google Apps Script bridge | `VITE_GOOGLE_SHEETS_API_URL` | blank | Explicit "missing configuration" error; admin barcode lookup shows no result |
| Push notifications | `EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS` | `false` | No Expo/FCM token registration; no device-token server calls |
| Remote sitemap generation | `ENABLE_REMOTE_SITEMAP_GENERATION` | unset/false | Sitemap plugin is skipped entirely; no Supabase client is constructed |
| Notification worker (API) | `ENABLE_NOTIFICATION_WORKER` | unset/false | Worker does not start; no push/SMS/email dispatch |
| Web vitals / error reporting | `VITE_VITALS_ENDPOINT`, `VITE_ERROR_ENDPOINT` | blank | Dev mode logs to console only; no remote beacon |
| Resend (edge function) | `RESEND_API_KEY` | unset | `email-webhook` fails closed with a logged error |
| Twilio (edge function) | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | unset | `sms-campaign-worker` runs in NO-OP mode |

## Running locally

Web local development is authorized as of 2026-10-18 (see the local test
exception above). Native/API remain subject to their dependencies. Per-app
commands, from each app directory:

- `apps/shopper-web`: `npm install`, then `npm run dev`
- `apps/shopper-native`: `npm install`, then `npx expo start`
- `apps/api`: `npm install`, then `npm run start:dev` (requires a reachable
  Postgres; local database provisioning is a later phase)

A local Supabase stack (Docker) is planned for a later phase.

## Enabling integrations locally

Set the relevant variable in the local env file, restart the dev server, and
never commit the value. Anything involving real credentials waits for the
phase that authorizes local secret provisioning.

## MCP servers (Freebuff Desktop)

The Desktop app does **not** read the config path that Supabase's setup page
prints for the `freebuff` client. The paths it actually reads are:

| Scope | Path | Applies to |
| --- | --- | --- |
| User | `~/.agents/mcp.json` | every project the app opens |
| Project | `<repo>/.agents/mcp.json` | this repository only |

`~/.config/freebuff/freebuff.json` belongs to the `freebuff` **CLI**, which is
not the Desktop app, and is ignored by it. `~/.config/freebuff-desktop/` is the
app's own profile; its `state.json.auth-secrets.json` holds OAuth tokens and
must not be hand-edited or copied.

Schema — one `mcpServers` object, keyed by server name:

```json
{
  "mcpServers": {
    "example-remote": {
      "type": "http",
      "url": "https://mcp.example.com/mcp?project_ref=<project-ref>"
    },
    "example-stdio": {
      "command": "npx",
      "args": ["-y", "some-mcp-server"],
      "env": { "API_KEY": "<value>" }
    }
  }
}
```

- Remote servers use `type: "http"` plus `url` (optionally `headers`).
  Local servers use `command` / `args` / `env`. There is no other transport key.
- Authentication is interactive: when a remote server answers `401`, the app
  starts the browser OAuth flow itself. There is no `freebuff mcp auth`
  equivalent for the Desktop app, and CLI tokens do not carry over to it.
- MCP tool sets bind at **session start**. After editing this file, relaunch
  the app or open a new thread; a running session keeps its original tools.
- A server entry grants the agent whatever that server grants. For local
  development, point `project_ref` at a disposable project — not at the legacy
  production project (see Golden rules). Do not commit a project-scoped
  `.agents/mcp.json` containing credentials; keep those at user scope.

The Supabase MCP server used for the Phase C1 read-only audit is configured at
user scope, not in this repository, so it is visible to every project the app
opens and grants no repo-local state.

Verify the file parses and the endpoint is reachable:

```powershell
node -e "JSON.parse(require('fs').readFileSync(process.env.USERPROFILE + '/.agents/mcp.json','utf8')); console.log('ok')"
curl.exe -s -o NUL -w "%{http_code}" "https://mcp.example.com/mcp"
# 401 = reachable, awaiting OAuth;  404 = wrong path or project ref
```

## Verifying the hardened state

```powershell
git status --short                    # expecting only the Phase 2 edits
git check-ignore apps/shopper-web/.env.local apps/shopper-native/.env.local apps/api/.env
git grep -n "QrLZWoUCSARVeuDA8fc1"    # no results expected
```

## Known remaining items (later phases)

- Legacy test scripts under `apps/api/` and `apps/shopper-native/` still
  reference the production Supabase project by URL. They are inert unless
  executed and are scheduled for cleanup in a later phase.
- `supabase/recovery_baseline/legacy_railway_db_archive_2026-09-23.json`
  contains a raw database export with customer PII. It must be handled
  deliberately (not copied, not printed) when the recovery phase is
  authorized.
- `PROJECT_HANDBOOK.md` predates Phase 1F in places — treat this document as
  the up-to-date source for local setup.
