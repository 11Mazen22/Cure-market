# WHITE-LABEL MERCHANT CONFIGURATION GUIDE (MODEL B)

**Architecture Model:** Model B — Config-Driven Single-Merchant Deployment
**Canonical Schema Package:** `@pharmacy/design-tokens` (`packages/design-tokens/src/whiteLabel.ts`)
**Native Loader:** `apps/shopper-native/src/config/merchantConfig.ts`
**Web Loader:** `apps/shopper-web/src/config/merchantConfig.ts`
**Template Manifest:** `merchant.config.example.json` (documentation template; see §7 note)

> **Revision note (independent audit):** The previous revision of this document listed environment
> variable names that do not exist in the code (`VITE_FEATURE_*`, `VITE_MERCHANT_FREE_SHIPPING`,
> `VITE_MERCHANT_DELIVERY_FEE`, `VITE_MERCHANT_CITY_*`) and an incorrect default identity
> ("Argon Commerce", `#0D6E5B`). This revision was rewritten against the actual loader and
> resolver source. Every key and default below was read from code; discrepancies are tracked as
> `WL-006` in [`REMAINING_BLOCKERS_AND_RISKS.md`](./REMAINING_BLOCKERS_AND_RISKS.md).
>
> **Session-2 update (2026-10-18):** a second neutralization batch landed after the initial rewrite —
> branch fallback/seed names are now config-driven (`getMerchantBrandName`), branch phone numbers are
> placeholders, suspension/special-order flows read the configured support email, the native
> email-link base defaults to a neutral placeholder, and `scripts/check-white-label.mjs` now covers
> 30 strict files (exit `0`). Findings extended: `WL-010`…`WL-014` (§10).
>
> **Session-3 rebrand (2026-10-18):** the template was fully re-branded from the live merchant to
> the neutral identity **Cure Market / كيور ماركت**. Replaced: all logos, app icons, adaptive icon,
> splash assets/video, favicons, PWA manifest, App Links (`assetlinks.json`), six store photos,
> app identity (`expo.name`, slug, bundle/package, hosts), native locale copy (ar/en, plus Arabic
> grammar fixes), the client promo code, API CORS defaults, the email-webhook source, seed branch
> names, sitemap/SEO defaults, and internal storage keys. The gate now reports **31 PASS / 0 FAIL /
> 0 backlog**; residual references are internal-only and listed in §12.
>
> **Session-3 continuation (2026-10-18):** final stragglers closed — native `slug`
> (`united-pharmacy` → `cure-market`), EAS `owner`/`extra.eas.projectId` removed,
> `google-services.json` → neutral placeholder, dev scripts (incl. a legacy absolute path),
> `Code.gs`, App-Link assetlinks, internal `caremarket*` → `curemarket*` ids — and the gate was
> **hardened to 40 strict surfaces** (singular/plural/slug/package/`Motaheda` variants; `app.json`
> whole-file strict). Gate: **exit `0`, 0 FAIL, 0 backlog**.

---

## 1. Architecture Overview (Model B)

- Each deployed instance serves a single merchant brand. There is no database-level `tenant_id`
  multi-tenancy; isolation between merchants comes from **separate deployments + Supabase
  projects**, not from UI configuration.
- Both `apps/shopper-native` (Expo / React Native) and `apps/shopper-web` (Vite / React) resolve
  brand identity, theme palette, contact channels, currency, and feature flags through the shared
  `resolveMerchantBrandConfig()` resolver in `@pharmacy/design-tokens`.
- The resolver validates every input (hex colors, finite numbers, non-empty strings) and falls
  back to the canonical neutral defaults on any missing/invalid value, so a partially configured
  deployment never renders broken or leaked branding.

## 2. Canonical Default Identity (no configuration)

Defaults live in `defaultMerchantBrandConfig` (`packages/design-tokens/src/whiteLabel.ts`):

| Field | Default value |
| :--- | :--- |
| `merchantId` | `default-store` |
| `nameAr` | `كيور ماركت` |
| `nameEn` | `Cure Market` |
| `taglineAr` | `رعاية صحية ومنتجات يومية موثوقة لباب بيتك` |
| `taglineEn` | `Trusted pharmacy, wellness & daily essentials delivered` |
| `logoUrl` | *(unset)* |
| `colors.primary` | `#0E7E74` |
| `colors.primaryLight` | `#E8F6F4` |
| `colors.primaryDark` | `#085B54` |
| `colors.accent` | `#D97706` |
| `colors.accentLight` | `#FEF3C7` |
| `contact.supportPhone` | `+201000000000` (placeholder; display form `+20 100 000 0000`) |
| `contact.whatsappPhone` | `201000000000` (placeholder) |
| `contact.supportEmail` | `support@example.com` (placeholder) |
| `contact.websiteUrl` | *(unset — no merchant domain is ever shipped)* |
| `currency.code` / `symbolAr` / `symbolEn` | `EGP` / `ج.م` / `EGP` |
| `currency.freeDeliveryThreshold` | `300` |
| `features.enablePrescriptions` | `true` |
| `features.enableManualPayments` | `true` |
| `features.enablePromoCodes` | `true` |
| `features.enableLoyalty` | `true` |
| `features.enableDriverApplication` | `true` |

## 3. Configuration Precedence

**Native (`apps/shopper-native`), highest priority first:**

1. **Runtime override** — `__setMerchantConfigOverrideForTests()` (tests) or a future runtime
   injector; applied last-merges over everything below.
2. **Environment variables** — `EXPO_PUBLIC_MERCHANT_*` (build/deployment time).
3. **`app.json` → `expo.extra.merchant`** — per-deployment bundled brand block (non-secret).
4. **Package defaults** — `defaultMerchantBrandConfig` (section 2).

**Web (`apps/shopper-web`), highest priority first:**

1. **Runtime override** — `__setMerchantConfigOverrideForTests()`.
2. **Environment variables** — `VITE_MERCHANT_*` (the web loader also accepts the matching
   `EXPO_PUBLIC_MERCHANT_*` key as a fallback for shared CI environments).
3. **Package defaults** — `defaultMerchantBrandConfig` (section 2).

## 4. Environment Variable Reference (actual code keys)

Every key below exists in the loaders. "Default" = value used when the key is unset.

| Setting | Native key | Web key | Default |
| :--- | :--- | :--- | :--- |
| Merchant ID | `EXPO_PUBLIC_MERCHANT_ID` | `VITE_MERCHANT_ID` | `default-store` |
| Brand Name (Arabic) | `EXPO_PUBLIC_MERCHANT_NAME_AR` | `VITE_MERCHANT_NAME_AR` | `كيور ماركت` |
| Brand Name (English) | `EXPO_PUBLIC_MERCHANT_NAME_EN` | `VITE_MERCHANT_NAME_EN` | `Cure Market` |
| Tagline (Arabic) | `EXPO_PUBLIC_MERCHANT_TAGLINE_AR` | `VITE_MERCHANT_TAGLINE_AR` | `رعاية صحية ومنتجات يومية موثوقة لباب بيتك` |
| Tagline (English) | `EXPO_PUBLIC_MERCHANT_TAGLINE_EN` | `VITE_MERCHANT_TAGLINE_EN` | `Trusted pharmacy, wellness & daily essentials delivered` |
| Logo URL | `EXPO_PUBLIC_MERCHANT_LOGO_URL` | `VITE_MERCHANT_LOGO_URL` | *(unset)* |
| Primary color | `EXPO_PUBLIC_MERCHANT_PRIMARY_COLOR` | `VITE_MERCHANT_PRIMARY_COLOR` | `#0E7E74` |
| Primary light color | `EXPO_PUBLIC_MERCHANT_PRIMARY_LIGHT_COLOR` | `VITE_MERCHANT_PRIMARY_LIGHT_COLOR` | `#E8F6F4` |
| Primary dark color | `EXPO_PUBLIC_MERCHANT_PRIMARY_DARK_COLOR` | `VITE_MERCHANT_PRIMARY_DARK_COLOR` | `#085B54` |
| Accent color | `EXPO_PUBLIC_MERCHANT_ACCENT_COLOR` | `VITE_MERCHANT_ACCENT_COLOR` | `#D97706` |
| Support phone | `EXPO_PUBLIC_MERCHANT_SUPPORT_PHONE` | `VITE_MERCHANT_SUPPORT_PHONE` | `+201000000000` |
| WhatsApp phone | `EXPO_PUBLIC_MERCHANT_WHATSAPP_PHONE` | `VITE_MERCHANT_WHATSAPP_PHONE` | `201000000000` |
| Support email | `EXPO_PUBLIC_MERCHANT_SUPPORT_EMAIL` | `VITE_MERCHANT_SUPPORT_EMAIL` | `support@example.com` |
| Website URL | `EXPO_PUBLIC_MERCHANT_WEBSITE_URL` | `VITE_MERCHANT_WEBSITE_URL` | *(unset)* |
| Currency code | `EXPO_PUBLIC_MERCHANT_CURRENCY_CODE` | `VITE_MERCHANT_CURRENCY_CODE` | `EGP` |
| Currency symbol (AR) | `EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_AR` | `VITE_MERCHANT_CURRENCY_SYMBOL_AR` | `ج.م` |
| Currency symbol (EN) | `EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_EN` | `VITE_MERCHANT_CURRENCY_SYMBOL_EN` | `EGP` |
| Free-delivery threshold | `EXPO_PUBLIC_MERCHANT_FREE_DELIVERY_THRESHOLD` | `VITE_MERCHANT_FREE_DELIVERY_THRESHOLD` | `300` |
| Enable prescriptions | `EXPO_PUBLIC_MERCHANT_ENABLE_PRESCRIPTIONS` | `VITE_MERCHANT_ENABLE_PRESCRIPTIONS` | `true` |
| Enable manual payments | `EXPO_PUBLIC_MERCHANT_ENABLE_MANUAL_PAYMENTS` | `VITE_MERCHANT_ENABLE_MANUAL_PAYMENTS` | `true` |
| Enable promo codes | `EXPO_PUBLIC_MERCHANT_ENABLE_PROMO_CODES` | `VITE_MERCHANT_ENABLE_PROMO_CODES` | `true` |
| Enable loyalty | `EXPO_PUBLIC_MERCHANT_ENABLE_LOYALTY` | `VITE_MERCHANT_ENABLE_LOYALTY` | `true` |
| Enable driver application | `EXPO_PUBLIC_MERCHANT_ENABLE_DRIVER_APPLICATION` | `VITE_MERCHANT_ENABLE_DRIVER_APPLICATION` | `true` |
| SEO canonical base URL (web only) | — | `VITE_SITE_URL` | *(unset — see §6)* |

Booleans accept `true/false/1/0` (case-insensitive). Numbers must parse finite; invalid values
fall back to the default. Hex colors must match `#RGB`/`#RRGGBB` or the default is used.
`accentLight` is intentionally not environment-configurable today (no loader reads it; it is
derived only through `defaultMerchantBrandConfig`).

## 5. Bundled `app.json` Merchant Block (native)

`apps/shopper-native/app.json` may carry a non-secret `expo.extra.merchant` object with the same
shape as `PartialMerchantBrandConfig`:

```json
"extra": {
  "merchant": {
    "merchantId": "acme-care",
    "nameAr": "متجر العناية",
    "nameEn": "Acme Care",
    "contact": { "supportPhone": "+201000000000", "supportEmail": "support@example.com" },
    "colors": { "primary": "#0E7E74" }
  }
}
```

The repository ships this block neutralized (placeholders only — no live merchant domain, phone,
or email). Environment variables always override this block at build time.

### 5.1 Build/deploy identity keys (per-merchant, NOT part of `extra.merchant`)

These `app.json` keys are **build identity** — they cannot be neutralized in a working deployment
and must be set explicitly when provisioning a new merchant:

| Key | Meaning | Provisioning rule |
| :--- | :--- | :--- |
| `expo.name` | Display name under the app icon | Set to the merchant's store name |
| `expo.slug` | EAS project slug | New slug per merchant deployment |
| `expo.ios.bundleIdentifier`, `expo.android.package` | Store identity | New IDs owned by the merchant; changing them later breaks store updates |
| `expo.ios.associatedDomains` / Android intent hosts | Universal links for the merchant domain | Set to the merchant's own web domain |

The repository now ships the **neutral template identity** (`Cure Market`, `cure-market`,
`com.curemarket.app`, `www.example.com`). The prepared gate `scripts/check-white-label.mjs` still
fails if any live merchant identity appears in the strict branding surfaces; build identity is no
longer reported as `INFO` because no live identity remains. A new merchant replaces these values
(and the stale root duplicate `app.json`) during provisioning.

### 5.2 Firebase configuration (native push)

`apps/shopper-native/google-services.json` ships as a **neutral placeholder** (`REPLACE_WITH_*`
values, no real project, no API key). To enable Android push notifications / Firebase features the
merchant must:

1. Create their own Firebase project for the app's bundle id (`com.curemarket.app` by default, or
   their own id once provisioned).
2. Download the real `google-services.json` from that Firebase project.
3. Replace the placeholder file at `apps/shopper-native/google-services.json` and rebuild.

This file is **not a secret** (it ships inside the app), but it must belong to the merchant's own
Firebase project. Android builds that require Firebase (push messaging) will not have a working
configuration until this is done; everything else builds without it.

## 6. Web SEO Site-URL Resolution

`apps/shopper-web/src/app/seo.ts` resolves the canonical base URL at runtime, highest first:

1. `VITE_SITE_URL`
2. active merchant `contact.websiteUrl`
3. `window.location.origin` (the domain the app is actually served from)
4. `https://example.com` (neutral placeholder for non-browser contexts)

No merchant domain is hardcoded in the SEO module. `index.html` likewise contains only neutral
metadata and no merchant-specific preconnects.

## 7. Template Manifest (`merchant.config.example.json`)

The root `merchant.config.example.json` is a **documentation template** describing the Config
Model B shape (it is not auto-loaded by either app — loaders read env vars and, on native,
`app.json`). Notes:

- Its sample values (`Acme Care Store`, `#0F766E`) are illustrative-only placeholders and do not
  need to match the runtime defaults in §2.
- Never put secrets (service-role keys, DB passwords) in this file or in any `EXPO_PUBLIC_*` /
  `VITE_*` variable — everything in this guide is public client-side configuration.

## 8. Onboarding a New Merchant Instance

1. **Brand**: set the `EXPO_PUBLIC_MERCHANT_*` / `VITE_MERCHANT_*` variables for the new
   deployment (or the `app.json` `extra.merchant` block for native builds without env management).
   Native builds must also set `EXPO_PUBLIC_APP_LINK_BASE` to the merchant's verified App Link
   domain — the code fallback is the neutral `https://example.com` (`WL-013`).
2. **Infrastructure**: provision a dedicated Supabase project and apply `supabase/migrations/`
   (`supabase db push`) — do not share a database between merchants in Model B.
3. **Catalog**: optionally seed a clean catalog via
   `supabase/seed/merchant_clean_reset_and_demo_seed.sql` — **only after** the backup/restore gate
   in [`SAFE_BACKUP_AND_RESTORE_RUNBOOK.md`](./SAFE_BACKUP_AND_RESTORE_RUNBOOK.md) is satisfied.
4. **Verify**: run the checks in §9 and confirm no live-merchant strings remain (the white-label
   scan described in `APP_REDESIGN_INTEGRATION_REPORT.md`).

## 9. Verification Commands

```bash
# Native white-label resolution + token tests
cd apps/shopper-native && npx jest src/__tests__/whiteLabel.test.ts

# White-label leak gate: strict surfaces must be merchant-neutral
node scripts/check-white-label.mjs          # exit 0 — 40 strict surfaces, 0 FAIL, 0 backlog

# Web: no raw console statements may be introduced
node scripts/check-no-console.mjs           # exit 0

# Typechecks
npm run typecheck                           # web (repo root)
cd apps/shopper-native && npx tsc --noEmit
cd apps/api && npx tsc -p tsconfig.json --noEmit

# Tests
cd apps/shopper-native && npx jest --ci --runInBand        # 12 suites / 162 tests
cd apps/api && npx jest --ci --runInBand --forceExit       # 7 suites / 38 tests

# Production build
cd apps/shopper-web && npm run build
```

## 10. Audit Findings (this revision)

| ID | Severity | Finding | Status |
| :--- | :--- | :--- | :--- |
| `WL-001` | MEDIUM | Prior report claimed unified Model B config; actual code was unified but defaults/docs disagreed | **PARTIALLY CONFIRMED** — code paths verified unified; docs corrected in this revision |
| `WL-002` | MEDIUM | `apps/shopper-web/index.html` hardcoded live merchant metadata | **FIXED (uncommitted in isolated workspace)** — neutral metadata, no live preconnect |
| `WL-003` | MEDIUM | `apps/shopper-web/src/app/layout.tsx` shipped live brand/domain constants | **FIXED** — `BRAND_NAME_AR/EN` now resolve via `getMerchantBrandName()`; city-specific copy neutralized |
| `WL-004` | MEDIUM | `apps/shopper-web/src/app/seo.ts` hardcoded live domain as `DEFAULT_SITE_URL` | **FIXED** — config-driven `resolveSiteUrl()` (§6) |
| `WL-005` | MEDIUM | `apps/shopper-native/app.json` `extra.merchant` leaked live domain/contact; `packages/design-tokens` default `websiteUrl` leaked live domain | **FIXED** — placeholders only; `websiteUrl` default unset |
| `WL-006` | LOW | This document's env-var table and defaults did not match code | **FIXED** — rewritten against source in this revision |
| `WL-007` | LOW | Remaining legacy marketing copy (About/Home/data/i18n strings) still references the original merchant | **FIXED (2026-10-18, session 3)** — web demo surfaces resolve brand/contact via config; native `i18n/locales/ar.json` + `en.json` fully rebranded with Arabic grammar fixes; the gate backlog scan reports no legacy strings |
| `WL-008` | LOW | No automated gate prevented re-introduction of live-merchant strings in branding surfaces | **FIXED** — `scripts/check-white-label.mjs` added (strict surfaces fail; backlog report-only); passes exit `0` with 31 strict surfaces and 0 backlog |
| `WL-009` | INFO | `app.json` build identity (`expo.name`, slug, bundle IDs, associated domains) still references the original deployment | **FIXED (2026-10-18, session 3)** — `Cure Market` / `cure-market` / `com.curemarket.app` / App Link host `www.example.com`; `owner` and `extra.eas.projectId` removed (root duplicate updated too) |
| `WL-010` | LOW | Branch fallback/seed names + branch phone numbers shipped live merchant identity in web (`branchesApi.ts`, `data.ts`) and native (`features/delivery/branches/data.ts`, unused `data/branchAddresses.ts`) | **FIXED** — names now resolve via `getMerchantBrandName()`; phones are placeholders; all four files are strict-gated |
| `WL-011` | LOW | Suspension pages + special-order flow shipped the live support email (`support@unitedpharmacies.net`) | **FIXED** — rendered from `getMerchantConfig().contact.supportEmail` |
| `WL-012` | LOW | Straggler live-brand strings: `ProductDetails` copy/badge, Web3Forms `from_name`, `AuthLayout` wordmark, `AdminLayout` tab title, design-tokens doc comments, catalog SVG fallback text, `AppBootstrapOverlay` key | **FIXED** — config/neutral values |
| `WL-013` | LOW | Native `EMAIL_REDIRECT_URL` base defaulted to the live merchant domain (`features/auth/api.ts`) | **FIXED** — neutral `https://example.com` fallback; every deployment MUST set `EXPO_PUBLIC_APP_LINK_BASE` (§8) |
| `WL-014` | INFO | Internal functional identifiers retained the legacy prefix: hyphenated storage keys (`united-pharmacies-*`, `united-*`), `UNITED10` legacy client promo code, native MMKV keys | **FIXED (2026-10-18, session 3)** — all storage keys/events renamed to `curemarket-*`; promo code → `WELCOME10`. Note: this resets persisted carts/sessions on existing installs — safe for a fresh template, but do not roll onto a live deployment without a state-migration plan |
| `WL-015` | MEDIUM | Every merchant-branded image still carried the live merchant logo (web + native icons, adaptive icon, splash images/video, favicons, PWA manifest, App Links, six store photos) | **FIXED (2026-10-18, session 3)** — new Cure Market asset suite generated at identical dimensions/aspects; `site.webmanifest` and `assetlinks.json` neutralized; residual internal references in §12 |
| `WL-016` | MEDIUM | Remaining deployment-identity stragglers outside the original gate list: native `slug`, EAS `owner`/projectId, Firebase `google-services.json` (live project values), dev scripts (incl. a legacy absolute path), `Code.gs`, App-Link assetlinks, internal `caremarket*` ids | **FIXED (2026-10-18, session-3 continuation)** — all replaced/neutralized; gate hardened to **40 strict surfaces** including these files; see `SESSION_3_EXECUTION_REPORT.md` §6 |

## 11. Security Notes

- This configuration layer governs **public visual identity only**. It is not an authorization
  boundary: merchant isolation is enforced by separate deployments/projects and by RLS.
- Never place service-role keys, JWTs, or database credentials in these variables — anything in
  `EXPO_PUBLIC_*`/`VITE_*` ships to clients.
- The Support Phone/Email/WhatsApp defaults are obviously-fake placeholders; a merchant instance
  must set real values or the UI will show placeholders (intentional fail-safe).

## 12. Residual references (internal only — not shipped)

| Location | Content | Why it is retained |
| :--- | :--- | :--- |
| `scripts/check-white-label.mjs` | forbidden-pattern definitions for the live identity | the gate must keep detecting any re-introduction |
| `supabase/.temp/linked-project.json` | live project ref/name | gitignored Supabase CLI link state (`supabase/.temp/` is in `.gitignore`) |
| `supabase/migrations/20260728090000_coupons.sql` | `UNITED10` comment | applied migration; editing changes checksums and is out of scope until an authorized migration window |
| `supabase/recovery_baseline/**` | legacy data/PII archive | evidence; must not be modified |
| `docs/**` (all historical audit docs) | historical audit findings | audit evidence; not part of the app surfaces |
| Deployed Supabase edge functions | old-brand email templates until redeploy | source rebranded; live deployment requires authorization (`B-04`) |

No merchant-visible surface (web, native, PWA manifest, App Links, generated `dist`) contains the
live merchant identity. Verification: `node scripts/check-white-label.mjs` (40 strict surfaces PASS /
0 FAIL) plus the source-scope straggler scan, which returned only the rows above.
