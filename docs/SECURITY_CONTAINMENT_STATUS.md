# Security Containment Status — credential exposure review

**Date:** session-3 baseline 2026-10-18 · session-6 counts-only re-scan 2026-10-19 · **session-7 credential classification census + repository gate 2026-10-19** · **session-8 repository replacement executed 2026-10-19 (§12)**
**Workspace:** `I:\White-template-Implementation-Isolated` (the only writable scope this session)
**Read-only scopes examined:** `I:\White-template`, `I:\White-template-App-Redesign-Isolated`, `I:\White-template-Master-Audit-Isolated` (+ read-only git queries on the original repository)
**Scope guard:** no production/live changes, no migrations, no deploys, no pushes, no history rewrite, no destructive operations. **No secret value was read, copied, transmitted, or printed** — every scanner records paths, counts, classifications and truncated SHA-256 fingerprints (`fp=` = 12 hex chars) only.
**Status vocabulary:** `VERIFIED` / `REMEDIATED — VERIFICATION PENDING` / `BLOCKED — OPERATOR ACTION` / `UNRESOLVED` (plus `PASS`/`FAIL` for scan outcomes).

---

## 1. Executive summary and residual risk

| Item | Status | Evidence |
| --- | --- | --- |
| Local redaction in this workspace (`SEC-019`) | **VERIFIED** | Session-2/3 redaction record; session-7 census finds zero JWT-class strings in application code — only public `anon` keys in the two sanctioned `.env.local` files |
| Repository-side secrets gate | **REMEDIATED — VERIFIED (this session)** | `scripts/check-no-secrets.mjs` added, wired into `npm run lint` and `npm run scan:secrets`; this workspace scan exits 0; `--strict` mode provided for legacy-copy verification |
| Read-only copies (working trees) | **BLOCKED — OPERATOR ACTION** | Strict scans 2026-10-19: `White-template` 13 findings (11 files), `Master-Audit` 13 (11), `App-Redesign` 7 (6); this workspace 0 — exact lists §3 + §9 |
| Original repository history | **BLOCKED — OPERATOR ACTION** | Token-bearing scripts confirmed committed (pickaxe: 31 commits; 19 HEAD files carry JWT-class fragments); 881 commits across all refs; remote-tracking branches present; anonymous fetch → HTTP 404 (**private or removed — UNVERIFIED**) |
| Repository replacement (session 8) | **EXECUTED — legacy archived; deletion pending operator** | Fresh private clean repo `11Mazen22/White-ecommerce-project-clean` — 1 commit, tree `0fe1397…`, all gates PASS (§12); legacy renamed `…-legacy`, archived, collaborator removed; old history (incl. the PII archive commit) remains until deletion — operator step |
| Classification correction (session 7) | **VERIFIED** | The session-3 “3 legacy `authenticated` tokens” are **one** hand-forged test JWT (fingerprint `8127d6a84101`; nil-UUID subject; source comment declares the signature invalid). Not a real user session — §3.1 |
| Legacy `anon` key for project `vtvuuvzoxxckixlqylro` | **VERIFIED (no live endpoint)** | Project host no longer resolves (DNS NXDOMAIN) while a control host resolves; HTTP transport error for the project host while `supabase.com` and the current project respond |
| Legacy `anon` key for the unlocatable environment (`iss=supabase`, no `ref`) | **UNRESOLVED (identity)** | Most plausibly an ephemeral local/self-hosted Supabase instance (issuance timestamp 2026-08-29); not locatable from the token itself — §7/§9-C |
| Provider-side revocation | **BLOCKED — OPERATOR ACTION** | No provider access from this environment; **no revocation is claimed**; steps §9 |
| `SESSION_HANDOFF.md` (secret-bearing at rest) | **UNRESOLVED — operator vault/rotate** | 3 identical local copies (this workspace included); untracked + gitignored; values intentionally not inspected — §3.3/§9-E |
| Current live project (`gntpxffonjvnvadjclpl`) | **PASS — no evidence of secret exposure** | No `service_role` value, no `sb_secret_*` value, no non-public key anywhere scanned |

**Residual risk (narrowed this session): LOW-to-MEDIUM.**
No current-project secret was exposed. All four distinct legacy JWT-class strings are either public-by-design (`anon` keys) or non-usable (forged token; deleted or unlocatable environment). The material residuals are: (a) persisted legacy strings + PII-era content in the original repository's history while its visibility is unverified; (b) legacy-string carriers on disk in the three read-only workspaces; (c) plaintext at-rest secrets in the three `SESSION_HANDOFF.md` copies. **This report does not declare the project release-ready** — `R-10`/`SEC-019` remain open in `REMAINING_BLOCKERS_AND_RISKS.md`.

### 1.1 Session-7 census (2026-10-19) — four workspaces, fingerprints only

| Workspace | Files scanned | Binary skipped | Oversize skipped | Files with findings | Strict-scan fail findings |
| --- | --- | --- | --- | --- | --- |
| `I:\White-template` | 1 966 | 154 | 8 | 21 | **13** (11 files) |
| `I:\White-template-App-Redesign-Isolated` | 1 106 | 10 | 0 | 8 | **7** (6 files) |
| `I:\White-template-Master-Audit-Isolated` | 1 412 | 87 | 0 | 17 | **13** (11 files) |
| `I:\White-template-Implementation-Isolated` | 1 528 | 10 | 0 | 11 (all allowed classes) | **0** (exit 0) |

Self-reported strict counts from the committed gate are identical per file to the census. Historical
session-3 baseline: 823 commits / “3 authenticated tokens” — both notions have been corrected below
(881 commits across all refs; one forged test JWT).

---

## 2. Methodology (session-7 toolchain; all value-free)

- **Census scanner** `sec7-census.mjs` (census + remediation-map modes) → evidence files
  `docs/security-evidence/sec7-census-report.json`, `docs/security-evidence/sec7-remediation-map.txt`.
- **Metadata descriptors** `sec7-describe.mjs` (lengths, char classes, placeholder heuristics, JWT
  header/claims structure, `iss`/`aud`/`role`/`exp`/`iat`/`ref` presence, `sub` prefix), plus
  `sec7-pemcheck.mjs`, `sec7-envlist.mjs`, `sec7-sbprobe.mjs`, `sec7-lineruns.mjs`,
  `sec7-shapemap.mjs`, `sec7-valmeta.mjs`.
- **Repository gate (new, committed):** `scripts/check-no-secrets.mjs` — fail classes: non-`anon`
  JWTs, `sb_secret_*`, private-key PEM bodies, GitHub/AWS/OpenAI/SendGrid/Slack token shapes,
  plausible real provider keys, real-looking database URLs; allowed-with-info classes: `anon`/
  publishable keys, truncated JWT fragments, Firebase client keys, localhost/default/placeholder
  database URLs, test fixtures. Runs per-workspace; `--strict` also fails on `anon` JWTs;
  `--root <dir>` targets the read-only copies.
- **Corroborating legacy scanners** (session 3/6): `token-counts-4ws.mjs`, `jwt-role-classify.mjs`,
  `jwt-ref-check.mjs` — re-run this session; agree on file sets.
- **Git inspection (read-only):** `rev-list --count --all`, `log` (per-file), `ls-files`,
  `grep -c` on `HEAD`, pickaxe (`-S`) commit counts, `check-ignore`, `status --porcelain`,
  `for-each-ref refs/remotes`.
- **Network classification (credential-free):** `Resolve-DnsName` per host; single anonymous
  `GET /auth/v1/health` probes. **DOCX:** XML entries extracted in memory and scanned without
  persisting text.
- **Fingerprints:** SHA-256 of the matched string, truncated to 12 hex — used for deduplication
  across copies; not reversible for high-entropy secrets.

---

## 3. Redacted credential inventory

### 3.1 Distinct credential classes

1. **`anon` key - current project** — fingerprint `02e2e1088073`; role `anon`; `ref=gntpxffonjvnvadjclpl`; issued 2026-03-30, exp 2036-03-29. 14 match instances: sanctioned local env (`apps/shopper-web/.env.local`, `apps/shopper-native/.env.local`), built bundles (`apps/shopper-web/dist`, original `apps/admin/dist`), four native test scripts (original + master-audit), and git `HEAD` in `apps/shopper-web/src/app/env.ts`, `apps/shopper-web/scripts/generate-sitemaps.mjs`, `apps/shopper-native/src/lib/supabase.ts` (the latter three are already fixed in the working trees; still in history). **Classification: public client key (RLS-protected) — keep for the apps; remove from dev scripts for hygiene.**
2. **`anon` key - unlocatable environment** — fingerprint `91746ed127b7`; role `anon`; no `ref`; `iss=supabase`; issued 2026-08-29T12:34:13Z, exp 2036-08-26. 18 instances = 6 API test scripts × 3 copies (original / app-redesign / master-audit). The scripts combine this key with the **current** project URL (mismatched-pair experiments). **Classification: public client key of an environment that cannot be identified from the token — most plausibly an ephemeral local/self-hosted Supabase stack created 2026-08-29 (the date matches the local-development phase). Low inherent risk (RLS-limited; no locatable target).** Status: `UNRESOLVED (identity)` + removal for hygiene.
3. **Forged `authenticated` test JWT** — fingerprint `8127d6a84101`; role `authenticated`; no `ref`; `iss=supabase`; issued 2026-08-29T12:34:13Z (same instant as #2), exp 2036-08-26; subject is an all-zero UUID (`sub8=00000000`), no email/session metadata. 7 instances: `apps/api/test_rest.js` (×3 copies), `apps/shopper-native/test_supabase.cjs` (×2), `apps/shopper-native/test_supabase.js` (×2). Source comment (visible in the redacted copy): “fakeJwt … invalid signature” + “can’t generate a valid JWT without the secret”. **Classification: hand-forged test fixture — not a usable live credential** (nil subject cannot own data; no Supabase session shape). Signature validity is unverifiable without the issuing secret; this residual and its contingency are in §9-C. Status: `BLOCKED — OPERATOR ACTION` only via §9-C.
4. **`anon` key - deleted project** — fingerprint `1c14a32a4474`; role `anon`; `ref=vtvuuvzoxxckixlqylro`; issued 2024-07-14, exp 2034-07-15. 2 instances: `apps/api/test_supabase.js` (original + master-audit). **Classification: public client key; the project host does not resolve (presumed deleted) — no live endpoint reachable.** Status: `VERIFIED (no live endpoint)` + removal for hygiene.
5. **Firebase/Google client key** — fingerprint `3275a6362a88` in `google-services.json` (original ×2, master-audit ×1). **Public-by-design mobile client configuration** (restricted by app signing); keep — verify restrictions remain enabled (operator, low priority).
6. **Fanar provider key — separate trail (never printed, never rotated here).** The value exists only in the sanctioned server-side local env `supabase/functions/.env.local` in this workspace (fingerprint recorded in the census artifact). It is absent from all repository files/history (`HEAD` greps clean) and from every other workspace. The `FANAR_API_KEY` occurrence in the AI-gateway config test is a distinct sequential test fixture. No action; keep server-side only.

**Negative findings (important):** no `service_role` JWT, no `sb_secret_*` value, no real private-key
body, and no third-party provider key anywhere in any of the four workspaces, in `HEAD`, or in the
scanned history surface.

### 3.2 Assessed non-credentials (false positives / allowed classes)

| Item | Why it is not a credential |
| --- | --- |
| `I:\White-template\apps\api\.env.example` | Placeholder-only: connection strings shaped like `USER:PASSWORD@POOLER_HOST`, empty/placeholder PEM header. Verified placeholder across **all 11 git revisions** (metadata descriptors; values never printed). |
| JWT fragments in `apps/api/src/modules/driver/README.md` (×2), `GET_SUPABASE_KEY.md` (×1) | Single-segment 36-40 char fragments of the standard JWT header — unusable on their own. Present in all copies including this workspace (documentation). |
| `.qoder/repowiki/en/meta/repowiki-metadata.json` (HEAD only; deleted in working tree) | Two single-segment fragments (36/40 chars); history-only; not usable. |
| `docs/United-Pharmacy-SOP-Guide-FIXED.docx` (HEAD `eyJ` grep hit) | **Not reproduced** when all `word/*.xml` entries were extracted and scanned → compressed-bytes artifact of the raw grep. |
| `supabase/recovery_baseline/object_classification_and_findings.md` (HEAD grep hit) | Fragment below any usable threshold (descriptor finds no JWT-class string). |
| `sb_secret` mentions in `generate-embeddings/index.ts` + one migration | Comment mentions only — literal immediately followed by a non-key character; no value. |
| Call-shaped code (`getStoredSessionToken()`, `getSessionTokenFromPayload_(payload)`, `extractActiveIngredients(`, Expo test fixtures) | Identifiers followed by `(`/`[` — no literals; scanner refined accordingly. |
| `docs/BACKUP_AND_RECOVERY_VERIFICATION.md` scratch URL | Localhost host with the well-known default scratch password — benign; optional <code>&lt;local-scratch-password&gt;</code> cosmetics when next edited. |
| Pooler URLs without credentials (`.temp/pooler-url`, docs snippets) | No password component. |

### 3.3 At-rest surfaces and adjacent items (carried forward, re-verified)

- **`SESSION_HANDOFF.md`** — present in original, master-audit and **this workspace** (identical,
  hash prefix `A149B3673372FB0D`), absent in app-redesign; untracked + gitignored (`.gitignore:26`);
  the repository's own `.gitignore` warns it “contains live infra secrets (DB password, worker
  secrets)”. Session-7 structural metadata: no URLs, no JWT-class strings, no assignment shapes
  (`=`/`:`), longest token-like runs ≤ 14 chars — values deliberately **not** read. Status:
  `UNRESOLVED — operator vault/rotate` (§9-E).
- **Legacy PII archive** `supabase/recovery_baseline/legacy_railway_db_archive_2026-09-23.json`
  (real customer PII: addresses/UUIDs/phones, counted only) — unchanged from session 3; keep under
  explicit access control or quarantine per `WORKSPACE_AND_PRESERVATION_PLAN.md` §5.
- **Old-brand artifacts in `docs\`** (`United-Pharmacy-SOP-Guide-FIXED.docx`, presentations,
  WhatsApp images) — quarantine candidates (unchanged; `R-12`).
- **`.env.local` client keys** (MapTiler, Web3Forms) — domain-restricted public client keys by
  design; operator may verify restrictions (low priority).
- **`tmp-npm-cache/`** — 291 MB npm cache; cleanup recommendation only (`R-14`).

---

## 4. Duplicate-vs-distinct analysis

- **4 distinct JWT-class credentials** across the four workspaces (fingerprints `91746ed127b7`,
  `1c14a32a4474`, `02e2e1088073`, `8127d6a84101`); **plus** one public mobile client key
  (`3275a6362a88`) and one server-side-only provider key (this workspace, sanctioned env).
- **Reuse pattern:** the three workspace copies of each script are byte-identical carriers (same
  fingerprints in original / app-redesign / master-audit); `test_rest.js` carries two distinct
  strings; native scripts reuse the same `anon` + forged pair; the current `anon` additionally
  appears in bundles, env files and git `HEAD`.
- **Hit accounting:** 41 JWT-class match instances total (14 + 18 + 7 + 2) across 30 file instances;
  file-level findings: 21 / 8 / 17 / 11 (original / redesign / master-audit / this workspace; the
  last one contains only allowed classes).
- **No other distinct credential classes** were found (no `service_role` JWTs, no `sb_secret_*`
  values, no provider API keys, no PEM bodies).
- **Corroboration:** the census, the committed gate, and the two legacy scanners agree on the file
  sets and roles.

---

## 5. Exposure paths and impact

- **Git history (highest organic exposure).** The 11 token-bearing scripts are **tracked** (3-4
  commits each; latest file touch 2026-09-09). `.env.example` is tracked with 11 commits —
  placeholder-only in every revision (metadata-verified). Pickaxe: **31 commits** change
  `eyJ`-counts repository-wide (21 under `apps/api` + native). `HEAD` carries JWT-class fragments in
  19 files (13 token scripts + `env.ts` + `generate-sitemaps.mjs` + `supabase.ts` + 2 doc fragments
  + `.qoder` metadata + docx artifact + recovery fragment). Remote-tracking refs (`origin/main`
  plus feature branches incl. `add/pharmacist-feature`, `codex/admin-lifecycle-compat`,
  `railway/code-change-*`) prove pushes occurred. Anonymous fetch → **404 (private or removed —
  UNVERIFIED)**; forks/clones cannot be observed from here.
- **Working trees on disk.** Three read-only copies retain the strings; this workspace does not
  (outside sanctioned env files).
- **Build artifacts.** Bundles carry only current-project `anon` keys (public by design); no bundles
  are tracked in git (0 files).
- **Logs.** No log file contained findings in any workspace.
- **Impact.** Current project: none (no secret material; `anon` keys are public and RLS-protected).
  Legacy A (`91746ed127b7` + forged token): no locatable environment; if one still existed, impact
  is bounded by that environment's `anon` RLS surface and a nil-subject `authenticated` claim.
  Legacy B (`vtvuuvzoxxckixlqylro`): domain dead; tokens inert. **Material residual:** legacy
  strings + PII-era content persist in repository history while its visibility is unverified →
  treat the repository as compromised-by-persistence until the operator decision (§9-A).
- **Honest limits.** Signature validity of the forged token cannot be proven without the issuing
  secret; repository visibility/forks are unverifiable from here; `SESSION_HANDOFF.md` values were
  not inspected by design.

---

## 6. Remediation performed (writable scope only)

- **Added the repository secrets gate** `scripts/check-no-secrets.mjs` (rules in §2) plus npm script
  `scan:secrets`; wired into `npm run lint` (typecheck → no-console → **no-secrets** →
  white-label). Verified: this workspace exits 0; read-only copies fail strictly by design until
  operator cleanup.
- **No further local redaction was required** — the session-2/3 redaction in this workspace is
  **VERIFIED** by the census (zero JWT-class strings in code; `.env.local` files carry only public
  `anon` keys). No replacement secrets were written into source or docs.
- **Evidence archived** under `docs/security-evidence/` (census JSON, remediation map,
  strict-scan outputs for all four workspaces, README) — all value-free.
- **Consumer check:** application code reads credentials from environment variables
  (`VITE_*`, `EXPO_PUBLIC_*`, server env); the AI gateway fails safe on missing configuration
  (session-4 tests); the redacted dev scripts now fail closed instead of carrying credentials.
- **Not done by design:** no rotation (no provider access — §7), no edits to the read-only
  workspaces, no history rewrite, no pushes, no replacement values in docs.

---

## 7. Provider-side evidence and blockers

- **Project `vtvuuvzoxxckixlqylro`:** `Resolve-DnsName` fails (control host resolves); anonymous
  HTTP request fails at transport level while `supabase.com` and the current project host respond
  (health endpoint replies `401` — reachable, `apikey` required). **Presumed deleted**; dashboard
  confirmation = operator (§9-B). *No revocation is claimed from this evidence.*
- **Unlocatable environment (credential #2/#3):** cannot be resolved from the token (no `ref`).
  Operator search vectors and contingency in §9-C.
- **Current live project:** no evidence of exposure; optional key-hygiene review in §9-F.
- **GitHub repository:** anonymous 404 → visibility unverifiable; the operator owns the decision
  (§9-A). Provider dashboards/credentials are **not** available in this environment — anything
  requiring them is `BLOCKED — OPERATOR ACTION`.

---

## 8. Verification: commands, outcomes, limitations

| Command (2026-10-19) | Outcome |
| --- | --- |
| `node scripts/check-no-secrets.mjs` (this workspace) | **exit 0** (7 info lines: doc fragments, allowed local URL, fixtures) |
| `node scripts/check-no-secrets.mjs --strict --root <copy>` ×3 | Expected non-zero: original 13, master-audit 13, app-redesign 7 findings (legacy dev scripts) |
| `node sec7-census.mjs` (4 workspaces) | Completed; per-workspace numbers §1.1; artifacts saved |
| `token-counts-4ws.mjs` + `jwt-role-classify.mjs` | Agree with the census file sets (11/6/11/2 file instances per copy) |
| `npm run lint` (typecheck + no-console + **no-secrets** + white-label) | **PASS** |
| `npm run build` + test suites (`test:shopper-web` 16/16, `test:domain-prescriptions` 15/15, `test:ai-gateway` 117/117) | **PASS** (re-run after the gate wiring) |
| Git: `rev-list --all --count` / pickaxe `-S eyJ` / `ls-files` / `check-ignore` | 881 commits / 31 pickaxe commits / token scripts tracked / handoff + env files ignored |
| DNS + anonymous health probes | Control resolves + responds; legacy project host fails resolution/connection |

**Limitations (explicit):** scanning covered working trees + text-level history queries; binary
files were skipped in scanning (154 / 10 / 87 / 10 per workspace) and large files (>4 MB: 8 in the
original) were skipped; git packfile blobs were not exhaustively decompressed (only tracked-path
greps + pickaxe + `HEAD` lens); provider dashboards were inaccessible; repository visibility cannot
be verified from here; `SESSION_HANDOFF.md` values were intentionally not read; external clones,
forks, CI caches and deployed environments are outside local verifiability. **No `VERIFIED`
status in this report infers revocation from file absence.**

---

## 9. Operator action checklist (each with prerequisites and verification criteria)

1. **A — GitHub repository decision (first, highest leverage).** *Prereq:* owner access on
   `11Mazen22/United-Motaheda`. *Steps:* check visibility, collaborators, forks; choose keep-private
   / delete / purge history (the repository is already treated as compromised-by-persistence).
   *Done when:* decision recorded; if purged — a fresh clone shows no JWT-class strings at any ref
   (`node scripts/check-no-secrets.mjs --strict --root <clone>` exits 0 and `git log --all
   -SeyJ` output is the empty set). Historical caveat: even after a purge, the legacy strings were
   live files on disk — §9-D/E still apply.
2. **B — Confirm deleted project `vtvuuvzoxxckixlqylro`.** *Prereq:* dashboard/org access.
   *Steps:* confirm absence (or delete if it somehow exists). *Done when:* dashboard shows no such
   project and the hostname still fails to resolve. (Domain evidence already indicates deletion —
   this is confirmation, not a change.)
3. **C — Contingency: locate/rotate the unlocatable environment (#2/#3).** *Prereq:* knowledge of
   the 2026-08-29 development setup. *Steps:* search for a Railway/self-hosted Supabase from that
   date; if found — rotate its JWT secret (invalidates the `anon` pair and the forged token in one
   move) or decommission it; if not found — no live consumer exists; proceed to §9-D. *Done when:*
   either record of rotation/decommission, or a documented “not found” conclusion. This is the only
   scenario in which the forged token could ever matter.
4. **D — Remove the strings from the three read-only workspaces.** *Prereq:* explicit authorization
   to edit `I:\White-template`, `I:\White-template-App-Redesign-Isolated`,
   `I:\White-template-Master-Audit-Isolated` (they are deliberately untouched by this session).
   *Steps:* use `docs/security-evidence/sec7-remediation-map.txt` (file → line → symbol →
   fingerprint); replace each literal with an environment-variable lookup (e.g.
   `process.env.SUPABASE_ANON_KEY`) or delete the diagnostic script if no longer needed; commit in
   the original with the repository decision in mind. *Done when:* `node
   scripts/check-no-secrets.mjs --strict --root <workspace>` exits 0 for each copy **and** the two
   legacy counts scanners report zero JWT-like strings.
5. **E — `SESSION_HANDOFF.md` vault + rotate.** *Prereq:* operator (only they may read the values).
   *Steps:* review the file, move named secrets into the password manager/vault, rotate the DB
   password + worker secret it names, replace the file with a pointer note, and confirm archive
   tooling excludes it. Applies to all three copies **including this workspace**. *Done when:* the
   file contains no values, the old password/secret fail, and re-scan finds no values.
6. **F — Optional current-project hygiene.** Review the dashboard for long-lived personal access
   tokens / API keys; verify MapTiler/Web3Forms client-key restrictions. No rotation mandated by
   this census.
7. **G — Carried quarantine items.** Approve the archive/old-brand/`tmp-npm-cache` moves
   (`R-12`/`R-14`, `WORKSPACE_AND_PRESERVATION_PLAN.md` §5).
8. **H — Re-run this audit after any action.** Commands: the four §8 rows + this document update.
   *Expected end state:* strict scans 0 across all workspaces; history decision recorded; handoff
   values vaulted. Then `R-10`/`SEC-019` can be re-statused.

---

## 10. Status and release implications

- **`SEC-019` (redaction):** local part `VERIFIED`; cross-workspace containment
  `BLOCKED — OPERATOR ACTION` (§9-D). **`R-10` (revocation/containment):** `BLOCKED — OPERATOR
  ACTION` (§9-A/B/C/E) — scope is now narrowed and correctly classified; no live-access path to the
  current project exists from any exposed string.
- **Release implications:** unchanged direction — keep the repository private, do not export the
  read-only workspaces or this workspace externally until §9-A/D/E complete, and do not treat the
  project as release-ready on the basis of this report (`B-01`/`B-02`/`R-10` remain open in
  `REMAINING_BLOCKERS_AND_RISKS.md` and `COMMERCIAL_RELEASE_GATE.md`). The new `lint` secrets gate
  protects every future commit in this workspace.

**Bottom line:** containment is materially better understood and the workspace is provably clean,
but the operator decisions on repository history, the read-only copies and the handoff file are
still required. `R-10`/`SEC-019` remain open.

---

## 11. Evidence index

| Evidence | Location |
| --- | --- |
| Session-7 census (fingerprints, file lists) | `docs/security-evidence/sec7-census-report.json` |
| Per-file remediation map for the read-only copies | `docs/security-evidence/sec7-remediation-map.txt` |
| Strict-scan outputs (all workspaces) | `docs/security-evidence/sec7-strict-scan-{ORIG,REDESIGN,MASTERAUDIT}.txt`, `sec7-scan-IMPL.txt` |
| Committed gate | `scripts/check-no-secrets.mjs` (+ `npm run scan:secrets`, wired into `lint`) |
| Session-7 scanners (value-free) | `C:\Users\mazen\AppData\Local\Temp\opencode\sec7-*.mjs` |
| Legacy corroborating scanners | `…\token-counts-4ws.mjs`, `…\jwt-role-classify.mjs`, `…\jwt-ref-check.mjs` |
| Git queries | read-only `git -C I:\White-template …` (rev-list, log, ls-files, grep, pickaxe, check-ignore) |
| Session-2 redaction record | `docs/IMPLEMENTATION_EXECUTION_REPORT.md` §4.4 |
| Finding register | `docs/FINAL_INDEPENDENT_AUDIT.md` (`SEC-019`), `docs/REMAINING_BLOCKERS_AND_RISKS.md` (`R-10`) |

---

## 12. Session-8 addendum (2026-10-19) — repository replacement executed

The operator approved the verified-snapshot replacement plan (with eight adjustments) and it was
executed and verified:

- **Legacy secured first:** `11Mazen22/White-ecommerce-project` was renamed to
  `White-ecommerce-project-legacy`, the `mazenman890-ui` collaborator was removed, and the repository
  was **archived** (read-only). No deletion. The original name was deliberately **not reused**, so
  GitHub's rename redirects keep resolving to the archived legacy repository.
- **Fresh repository:** `11Mazen22/White-ecommerce-project-clean` created private and populated with a
  single initial commit — `9e02e813ef189bff2da2b89dae5967886a6dc341`, 1 460 files, tree
  `0fe139748779bba2a9f4ebdff7beb1b2d880e626` (the exact snapshot anchored by the approval package).
  All four gates pass on the exact committed content **and again on a fresh clone**:
  `check-no-secrets` (default + strict) exit 0, `check-white-label` PASS, `check-no-console` exit 0.
- **Integrations neutralized/verified on the fresh repository:** 0 webhooks · 0 deploy keys ·
  0 deployments · Actions **disabled before the first push** (the two lockfile-sync workflows remain
  in the tree but cannot run or auto-commit) · **0 workflow runs observed**. No Railway/Vercel project
  is linked; the legacy repository's Railway link is inert (archived repositories reject pushes).
- **Access:** collaborator invitation (write) re-sent to `mazenman890-ui` — acceptance pending.
- **Snapshots/evidence:** staging index + sealed archive (sha256 `49F74991…`) unchanged; GitHub-state
  mirror (6 branches + 11 PR refs) preserved at `WhiteTemplate-Backups\github-mirror-20261019\`;
  approval + verification package at `WhiteTemplate-Backups\github-replacement-20261019\`
  (details: `SESSION_8_EXECUTION_REPORT.md` §3).
- **Still open from §9:** **A** — legacy repository **deletion** remains the operator step (the local
  token still lacks `delete_repo`; the archive keeps the history readable-only meanwhile); **D** — the
  read-only copies still carry the legacy strings; **E** — `SESSION_HANDOFF.md` vault/rotate.
- **Session-8 continuation (value-free classifications):**
  - `SESSION_HANDOFF.md` — 3 identical copies (IMPL / originals / Master-Audit; absent in
    App-Redesign), 402 B, sha256 `a149b367…`, 9 lines; **no URL/`eyJ`/credential-value content**
    (operator-instruction prose only); no copy inside any snapshot or approval-package zip.
  - `apps/shopper-native/assets/adi-registration.properties` — 27 B single line, 26 chars = 25
    uppercase + 1 digit, no symbols/`=`/URL; added 2026-05-27 with native-app work; **unreferenced by
    any code**; shape inconsistent with JWT/API-key classes → classified **low-risk registration
    identifier**; operator to confirm origin; remove/rotate only if it proves to be a live credential.
  - Sealed archive re-hashed (`wl-snapshot-tree.zip` = `49F74991…`, exact match); backup verifier
    re-run PASS (22/22 objects); edge-function drift matrix + `driver-location` restoration recorded
    (`SESSION_8_EXECUTION_REPORT.md` §4).
- **Caution:** do not push from any old local copy (e.g. `I:\White-template`) — its remote redirects
  to the archived legacy repository (pushes will be rejected, but avoid surprises).

---

## 13. Session-9 addendum (2026-10-19)

Value-free status update; no secret values were read or recorded.

- **Operator-step precision (legacy deletion):** the locally authenticated `gh` token was verified
  (read-only `gh auth status`) to carry scopes `gist, read:org, repo, workflow` — **no
  `delete_repo`**. The operator's deletion step therefore is:
  `gh auth refresh -h github.com -s delete_repo` → `gh repo delete 11Mazen22/White-ecommerce-project-legacy --yes`
  (or delete via the repository settings web UI). Not executed here; the repository stays archived
  and read-only meanwhile.
- **`adi-registration.properties`:** a value-echo scan proved the 26-character value exists in
  **exactly one file** (itself — no copies anywhere in the workspace), and a word-boundary reference
  scan found no code references (the earlier `ADI` hit is an ai-gateway comment meaning "admin
  surfaces"; `MAADI_PHONE` is an unrelated branch constant). Classification unchanged: unreferenced
  registration identifier; operator confirms origin; remove only if it proves to be a live credential.
- **`SESSION_HANDOFF.md`:** the three known copies were re-confirmed present today (IMPL / original /
  Master-Audit — 402 B each; App-Redesign has none). Structurally unchanged from §12's classification
  (no URL/`eyJ`/credential values; operator-instruction prose). Vault/rotate (§9-E) remains the
  operator decision.
- **Fanar API key:** unchanged, separate finding — not printed, not rotated against an unverified
  target, AI gateway not deployed.
- **Repo-side gate:** `node scripts/check-no-secrets.mjs` (default + strict) continues to be the
  verification tool; session-9 battery re-runs recorded in `SESSION_9_EXECUTION_REPORT.md`.

---

## 14. Session-10 addendum (2026-10-19)

Value-free status update; no secret values were read or recorded. Full battery:
`SESSION_10_EXECUTION_REPORT.md`.

- **Working-tree re-scan:** default + strict secret scanners exit 0; the same 7 benign infos as
  inventoried before — no new hit.
- **Git-history re-scan:** pattern sweeps over the full local history (JWT-like literals, private-key
  markers, credentials in URLs, provider `sk-` keys, `service_role`) returned only the known benign
  hits already inventoried (GET_SUPABASE_KEY.md, the driver README, two documentation examples). No
  history rewrite was performed at any point; `main` = `11207d7` (session-9 work recovered and
  committed locally; remote unchanged).
- **Built assets (`apps/shopper-web/dist`):** zero `service_role` / `SUPABASE_SERVICE_ROLE` /
  private-key / provider-key markers; the expected publishable anon-key material appears only as
  `eyJ`-prefixed strings (client-shipped by design; 7 occurrences). No new leak class.
- **Drift evidence integrity:** the hash-anchored deployed-source package was re-verified end-to-end
  (16/16 files, SHA-256 + byte length) via the new `scripts/security/verify-drift-evidence.ps1`; the
  session-8 state tally stands (8 identical / 4 differ / 4 remote-only).
- **Advisors refresh:** `get_advisors(security)` matches the recorded baseline exactly (11 INFO,
  5+5+96+1 WARN incl. leaked-password protection `AR-03`); no new advisory category appeared.
- **Cron dependency classification (value-free):** jobs 6/7 impersonate one fixed **admin** identity
  via `request.jwt.claims`; they are **inactive** and remain so. No cron command embeds a JWT, apikey,
  bearer token, or URL. Protection: reset-script r5 fail-closed guard + `RESET_DATA_MANIFEST.md` §1.2.
- **Operator checklist (§10) unchanged** — legacy-repo deletion, `adi-registration.properties`
  origin, handoff-file vault/rotate, and credential-rotation decisions remain operator-only items;
  `gh` still lacks `delete_repo`.

Containment status unchanged: no re-openings, no new findings.

---

## 15. Session-11 addendum (2026-10-19)

Value-free status update; no secret values were read or recorded (one hygiene note below). Full
battery: `SESSION_11_EXECUTION_REPORT.md`.

- **Legacy repo secret scanning is DISABLED.** Read-only API check: secret scanning is not enabled
  for `White-ecommerce-project-legacy` (archived). Pre-deletion scanning of that history is therefore
  impossible with current capabilities — the containment decision (delete or consciously accept) is
  unchanged and remains operator-only; `gh` still lacks `delete_repo`.
- **Clean repo re-confirmed:** private, not archived, admin permission, sole collaborator `11Mazen22`;
  the pending write invitation to `mazenman890-ui` is still open.
- **Hygiene note (transparency, not a finding):** during session-11 `supabase db dump` probing, the
  CLI printed its generated bootstrap script — which includes the CLI-managed **temporary login-role
  credential** — to this session's local console output once. That credential is auto-rotated by the
  CLI on every invocation (several further invocations followed), was never written to any file,
  never committed, and raises no scanner hit; it is recorded here purely for audit transparency.
- **Return-pipeline drift (`B-06`) is NOT a security finding:** the defect is availability
  (`get_return_eligibility` errors live); ACLs are correct (anon denied, authenticated allowed) and
  no data exposure was observed. Tracked in `REMAINING_BLOCKERS_AND_RISKS.md`.
