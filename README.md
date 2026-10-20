# Cure Market — White-Label Pharmacy Commerce

A white-label pharmacy commerce monorepo: a Vite/React web storefront with the
staff back-office embedded under `/admin`, an Expo/React Native app for
customers, drivers, and pharmacists, and a small optional NestJS ops API.
Postgres, Auth, Storage, Realtime, and Edge Functions run on Supabase Cloud.

See [PROJECT_HANDBOOK.md](./PROJECT_HANDBOOK.md) for the detailed architecture
and [docs/](./docs) for the current release, security, and operations records.

## Apps

| Path | Status | What it is |
| --- | --- | --- |
| `apps/shopper-web` | **Active** | Public storefront + staff admin panel (`/admin`). Vite + React. |
| `apps/shopper-native` | **Active** | Customer, driver, and pharmacist personas in one Expo app. |
| `apps/api` | **Optional** | NestJS admin/ops service (delivery quoting, driver uploads, notification worker). Not required for the storefront or native app. |
| `packages/*` | **Shared** | `contracts`, `api-client`, `domain-*`, `design-tokens`, `ui-native`, and other workspace packages. Only the imported ones are load-bearing. |
| `apps/cashier-mobile`, `apps/customer-mobile`, `apps/ops-dashboard`, `apps/courier-mobile` | **Stubs** | Empty/scaffold directories kept for reference; not part of the running product. |
| `apps/admin` | **Removed** | Superseded by the embedded admin panel in `apps/shopper-web`. |

## Requirements

- Node.js 22–24 recommended (the optional API requires >=22; the web/native workspaces accept 20+)
- npm 11
- Supabase CLI (only for Edge Function deploys, migrations, and secrets)
- Expo tooling (only for the native app)

## Setup

Install workspace dependencies from the repository root:

```bash
npm install
```

Create local environment files from the examples and fill in your own project
values. These files are gitignored; never commit real secrets.

```bash
# Web
cp apps/shopper-web/.env.example apps/shopper-web/.env.local

# Native
cp apps/shopper-native/.env.example apps/shopper-native/.env.local

# Optional API
cp apps/api/.env.example apps/api/.env
```

On PowerShell, use `Copy-Item <source> <destination>` for the same three steps.

The minimum web/native configuration is a Supabase project URL and its **public**
anon/publishable key. The `service_role` key belongs only in server-side runtime
configuration (the API and Edge Functions) and must never be placed in a
client bundle or a `VITE_*` / `EXPO_PUBLIC_*` variable.

## Run

```bash
# Web storefront + admin (http://localhost:5173)
npm run dev

# Native app
npm --workspace @pharmacy/shopper-native run start

# Optional API (requires apps/api/.env with a reachable Postgres)
cd apps/api && npm run start:dev
```

## Verify

```bash
npm run typecheck        # web TypeScript
npm run lint             # typecheck + console + edge-handler + secret + white-label gates
npm run build            # production web build
npm run test:ai-gateway
npm run test:domain-prescriptions
npm run test:shopper-web
```

Native typecheck: `npm --workspace @pharmacy/shopper-native run typecheck`.

## AI assistant

All AI traffic goes through the `ai-gateway` Edge Function. The browser and
native clients never see the provider key. Configure the server-side secret
once per Supabase project:

```bash
supabase secrets set --env-file ./path/to/server-only.env --project-ref <project-ref>
```

The gateway currently uses `FANAR_API_KEY`. Health is available at
`GET /functions/v1/ai-gateway` with `{"action":"health"}`; when the key is
missing the gateway fails closed with `not_configured` instead of fabricating a
reply.

## Documentation

- [PROJECT_HANDBOOK.md](./PROJECT_HANDBOOK.md) — architecture and known issues
- [docs/local-development.md](./docs/local-development.md) — local setup rules
- [docs/WHITE_LABEL_MERCHANT_SETUP.md](./docs/WHITE_LABEL_MERCHANT_SETUP.md) — per-merchant branding
- [docs/COMMERCIAL_RELEASE_GATE.md](./docs/COMMERCIAL_RELEASE_GATE.md) — release gate
