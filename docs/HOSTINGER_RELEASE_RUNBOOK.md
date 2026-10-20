# HOSTINGER RELEASE RUNBOOK (web storefront)

**Target site:** `https://unitedpharmacy.net` (Hostinger shared hosting, `Server: hcdn`, hPanel)
**Remote root:** `/domains/unitedpharmacy.net/public_html/` on the Hostinger FTP host
(`46.202.172.139`, FTP/21, account `u915226216` — the credential is stored in the operator's
FileZilla profile and is **never** written to this repository, a log, or a command line).
**Artifact:** `apps/shopper-web/dist` produced by `npm run build` (root workspace script).

> **Gate precondition:** this runbook may only be executed after the release gate is granted
> (see `COMMERCIAL_RELEASE_GATE.md`). As of session 17 the gate status is **DENIED**
> (`B-02` — no staging environment). Everything below is prepared but **not executed**.

---

## 1. Why FTP (and not a git push)

The live site is **not** served by Vercel and has no git-connected deployment. Vercel holds an
unrelated project only. The publish path is therefore a file upload to Hostinger over FTP.

## 2. What the remote document root contains today

`/domains/unitedpharmacy.net/public_html/`

| Entry | Note |
| :--- | :--- |
| `index.html` | SPA shell, 5277 bytes, references `/assets/index-EF4HLdoq.js` (the pre-session-17 bundle) |
| `assets/` | hashed JS/CSS chunks of the currently deployed build |
| `.htaccess` | Apache rewrite rules (SPA fallback + caching) — **must** be present |
| `_redirects` | Netlify-style redirects (ignored by Apache, kept for parity) |
| `site.webmanifest`, favicons, `apple-touch-icon.png`, `android-chrome-*.png` | icons |
| `.well-known/` | asset links / verification files |

The sibling domains `shop.unitedpharmacy.net/public_html` and `unitedpharmacy.io/public_html` are
**empty** and are not deployment targets.

`apps/shopper-web/dist` reproduces this layout exactly (`.htaccess`, `_redirects`,
`site.webmanifest`, the icon set, `.well-known/`, `assets/`, `index.html`), so the publish is a
plain recursive upload of the build output.

## 3. Publish procedure

1. **Pre-flight**
   - `npm run lint` → exit 0
   - `npm run build` → exit 0 (`apps/shopper-web/dist`)
   - `npm run test:shopper-web` / `test:domain-prescriptions` / `test:ai-gateway` → all green
   - confirm `dist/index.html` references the **new** entry chunk (e.g. `/assets/index-<hash>.js`)
2. **Back up the live bundle** (rollback material) — download the current `index.html` and the
   current `assets/` manifest (file names + sizes) into a local, non-repository folder, e.g.
   `%LOCALAPPDATA%\WhiteTemplate-Secrets\release-backups\<timestamp>\`. Keep at least the previous
   `index.html` and the list of previous asset names so a rollback can restore them.
3. **Upload** `dist/assets/*` to `/domains/unitedpharmacy.net/public_html/assets/`
   (hashed file names never collide, so the upload is additive and safe while the old
   `index.html` is still live).
4. **Upload** the remaining static files (`.htaccess`, `_redirects`, `site.webmanifest`, icons,
   `.well-known/`).
5. **Upload `index.html` last** — this is the atomic switch: until it lands, visitors keep the
   previous bundle.
6. **Prune stale assets** — delete files in `assets/` that are not referenced by the new
   `index.html` and its chunk graph. Do this only after step 5 and only for files that the new
   build does not reference (keep the previous bundle's files until the new site has been
   verified).
7. **Verify** (section 4).

## 4. Post-deploy verification

| Check | Expectation |
| :--- | :--- |
| `GET https://unitedpharmacy.net/` | HTTP 200, `Server: hcdn`, references the **new** entry chunk |
| `GET /assets/<new-entry>.js` | HTTP 200 |
| `GET /products`, `/register`, `/login` | HTTP 200 (SPA fallback via `.htaccess`) |
| Browser E2E at 1440x900 and 390x844 | home/products/register render; the **mobile AI assistant launcher is present**; one AI turn returns HTTP 200 with a reply naming *Cure Market* |
| Branding scan of the rendered DOM | zero occurrences of the retired wordmark or any other brand |
| Browser console / network | zero errors |

## 5. Rollback

1. Re-upload the backed-up `index.html` (points at the previous bundle).
2. Re-upload or keep the previous `assets/` files (they were only pruned in step 6, so a rollback
   before pruning needs no asset restore at all).
3. Re-run the verification table in section 4.
4. Rollback window: the previous bundle stays valid as long as its hashed assets are present, so
   prune stale assets only after the new site has been confirmed healthy.

## 6. Notes and limits

- The FTP credential is read at run time from the operator's FileZilla profile
  (`%APPDATA%\FileZilla\recentservers.xml`). It is decoded in memory only; it must never be
  written to a file in the repository, printed in a terminal transcript, or passed as a command
  line argument.
- A Hostinger API token file (`.api_token`) exists in the FTP account root. It was **not** read
  and must not be exposed; it is only relevant if hPanel API automation is preferred later.
- The native app (`apps/shopper-native`) is published through Expo/EAS and is **not** part of this
  runbook.
- The Edge Functions and the Supabase database are deployed separately
  (`supabase functions deploy`, `supabase db push`); session 17 changed neither.
