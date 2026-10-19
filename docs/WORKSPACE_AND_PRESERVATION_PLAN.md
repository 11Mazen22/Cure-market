# Workspace & Preservation Plan

**Date:** 2026-10-18 (session 3 continuation program)
**Directive (user):** *Preserve all project work and the original workspace; make no destructive
changes; keep everything recoverable.* This plan records what exists, what is protected, what is
proposed for quarantine, and how a restorable source archive is produced.

---

## 1. Workspace inventory (read-only facts, 2026-10-18)

| Workspace | Role | `.git`? | `supabase/migrations` files | `node_modules` | Notes |
| --- | --- | --- | --- | --- | --- |
| `I:\White-template` | Original repo (source of history) | **YES** — branch `main`, **823 commits**, origin `https://github.com/11Mazen22/United-Motaheda.git`, remote refs present, **475 uncommitted entries** | 148 | present | The only workspace with git metadata. Never rewritten, never pushed from here. Size (2026-10-18): **2,099 MB / 153,343 files**. |
| `I:\White-template-Implementation-Isolated` | **Primary working copy** for this program | no | **153** (151 + 2 new unapplied SEC-012/014 migrations) | present | All session-2/session-3 changes are uncommitted filesystem state (`R-01`). Size (2026-10-18): **1,878 MB / 188,566 files**. |
| `I:\White-template-App-Redesign-Isolated` | App-redesign track | no | none (no `supabase/` dir) | no | Contains its own `apps/`, `docs/`, `Code.gs`, roadmap files. Size (2026-10-18): **19 MB / 1,154 files**. |
| `I:\White-template-Master-Audit-Isolated` | Audit snapshot | no | 148 | no (web) | Has `release-assets/`, `.validation/`, full audit trail. Size (2026-10-18): **33 MB / 1,536 files**. |

Other fact: token-bearing legacy scripts exist in the original + master-audit (+ app-redesign) —
see `SECURITY_CONTAINMENT_STATUS.md` §3. Nothing in this plan changes them.

---

## 2. Preservation guarantees honored so far

- No workspace folder was moved, renamed, merged, or deleted.
- No git history operations anywhere (no commits, no pushes, no filter/purge).
- No files deleted in this session. (Session 2 deleted 26 already-replaced brand assets per its own
  mandate; delete candidates now always go through §4 quarantine first.)
- All new work lives inside `I:\White-template-Implementation-Isolated` only (docs, two migration
  files, identity fixes, scanner scripts kept outside the workspace in `%TEMP%\opencode`).

---

## 3. Restorable source archive (R-01 mitigation) — created at session end

Purpose: the implementation workspace has **no git history**, so every change is a single untracked
working tree. A secret-scanned archive snapshot makes the state recoverable without depending on the
disk.

**Archive job** (run at the end of this session, and re-runnable any time):

```powershell
# 1) Secret-scan the tree first (redacting scanners; abort on unexpected hits)
node C:\Users\mazen\AppData\Local\Temp\opencode\redact-scan.mjs
# 2) Create the archive with exclusions (node_modules, caches, secret-bearing files)
tar -a -cf C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\impl-source-2026-10-18.zip `
    --exclude=node_modules --exclude=tmp-npm-cache --exclude=apps/shopper-native/android `
    --exclude=apps/shopper-native/ios --exclude=.expo --exclude=dist --exclude=.gradle `
    --exclude=SESSION_HANDOFF.md --exclude=apps/shopper-web/.env.local `
    --exclude=apps/shopper-native/.env.local `
    -C I:\White-template-Implementation-Isolated .
# 3) Manifest + hash
Get-FileHash C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\impl-source-2026-10-18.zip -Algorithm SHA256
```

**Status — CREATED (2026-10-18):** `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\impl-source-2026-10-18.zip`
— **12.75 MB** (13,374,027 bytes), **1,705 entries**, SHA-256
`C1A11AF1D77B74FAEF8A43E085A7F13DF224AE42F3DA85667786EFE53680FAA6`. Verified after creation: key
docs/migrations/config files present; `SESSION_HANDOFF.md`, `.env.local`, `node_modules`, `tmp-npm-cache`,
`dist`, `supabase/.temp` absent.

Notes: `.env.local` files are excluded (they hold only public anon/client keys, but exclusion keeps
the archive environment-neutral); `SESSION_HANDOFF.md` is always excluded (secret-bearing);
`google-services.json` ships as the neutral placeholder (no legacy Firebase values remain).

**Restore:** unzip to a folder of choice; run `npm install` at the repo root (and per app as
documented in `docs/local-development.md`); recreate `.env.local` from the merchant/operator vault.

---

## 4. Quarantine list (old-brand & PII artifacts) — **nothing moved yet; awaiting approval**

These files remain in place today. Proposed: move (not delete) into
`C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\quarantine-2026-10-18\` with a manifest, once the
user approves. They are user/commercial artifacts — not agent-created — so the agent will not delete
them.

| Artifact | Size | Why quarantine |
| --- | --- | --- |
| `docs\presentations\United-Pharmacy-System-Guide.pptx` | 3.8 MB | Old-brand system guide (commercial artifact). |
| `docs\presentations\United-Pharmacy-System-Guide [Autosaved].pptx` | 1.4 MB | Same (autosaved variant). |
| `docs\United-Pharmacy-SOP-Guide-FIXED.docx` | 1.3 MB | Old-brand SOP guide. |
| `docs\Gemini_Generated_Image_.png` | 342 KB | Old-brand-era image (July 2026). |
| `docs\WhatsApp Image 2026-07-10 at 6.37.30/31 PM*.jpeg` (×5) | ~279 KB | Old-brand-era chat screenshots (`SEC-019`-adjacent context). |
| `supabase\recovery_baseline\legacy_railway_db_archive_2026-09-23.json` | 14.6 KB | Contains real legacy customer PII (counts in `SECURITY_CONTAINMENT_STATUS.md` §3.3). |
| `SESSION_HANDOFF.md` (3 copies) | ~0.4 KB each | Secret-bearing per repo `.gitignore`; vault it, then replace with a pointer note. |

## 5. Cleanup candidates (non-destructive, after approval)

| Item | Size | Recommendation |
| --- | --- | --- |
| `tmp-npm-cache\` | **291.4 MB / 2 966 files** | Delete (npm build cache; regenerable). |
| `apps\api\` diagnostic scripts (88 files) | small | Keep in place, but **exclude from any export/archive published to third parties** (contain UUID fixtures; redacted already). |
| `ollama\railway.toml` + `Dockerfile.ollama` | tiny | Legacy Ollama-on-Railway config; keep as history (harmless), exclude from merchant-facing exports if desired. |

---

## 6. Do-not-do list (standing)

1. No merging, deleting, or renaming of the four workspace folders.
2. No `git init` / commit / push in the isolated workspaces (archive is the recovery mechanism
   instead), and no history rewrite in `I:\White-template` without an explicit operator plan.
3. No live-project changes of any kind from these workspaces (see remediation plan gate).
4. No deleting quarantine items — move only, with manifest + hashes, and only on approval.

## 7. Pending user decisions

1. Approve moving the quarantine list (§4) to the backups folder (or keep in place / delete —
   your call; recommendation: move).
2. Approve deleting `tmp-npm-cache` (§5).
3. GitHub repo decision for `11Mazen22/United-Motaheda` (private? delete? history purge?) — see
   `SECURITY_CONTAINMENT_STATUS.md` §9.
