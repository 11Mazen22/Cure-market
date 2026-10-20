# @pharmacy/api

Small NestJS admin/ops service. It is **optional**: the storefront and native
app talk directly to Supabase (PostgREST, Auth, Storage, Edge Functions). The
API exists for a handful of operations that need server-side logic, such as
delivery-fee quoting, driver document uploads, and the notification worker.

## Setup

```bash
cd apps/api
npm install
cp .env.example .env
# Fill DATABASE_URL, DIRECT_URL, SUPABASE_URL, and the Supabase keys.
```

The API needs a reachable Postgres database. It is not required for local
storefront or native development, and it is not started by the root `npm run
dev`.

## Run

```bash
npm run start:dev    # watch mode
npm run build        # production build
npm run start:prod   # run dist/main.js
npm test             # Jest
```

## Configuration

See [`.env.example`](./.env.example). The notification worker is disabled by
default (`ENABLE_NOTIFICATION_WORKER=false`) and must not be enabled until
recipients and provider credentials are verified.

The `service_role` key and database credentials are server-only. Never copy
them into `apps/shopper-web/.env.local`, `apps/shopper-native/.env.local`, or
any `VITE_*` / `EXPO_PUBLIC_*` variable.

## Notes

- Most `/admin/*` routes were built for the removed standalone `apps/admin`.
  They remain available but currently have no in-repo caller; the embedded
  admin panel in `apps/shopper-web` uses Supabase directly.
- The driver REST flow is legacy; the native driver persona uses Supabase
  directly.
