# Session 12 - blockers and required actions (2026-10-19)

Release remains **NOT READY - BLOCKERS REMAIN**. One blocker moved from "fix prepared" to
"applied + verified live" (`B-06`). The rest are unchanged in nature, but `B-01` now has a
fully validated, installed toolchain (missing only the credential) and `B-02` has an explicit
operator decision path (create a new free project).

## ACTIONS REQUIRED FROM THE OPERATOR (ordered; exact paths)

| # | Action | Exact step | Unblocks |
|---|---|---|---|
| O-1 | B-01 credential handoff | Write the production DB password (single line) to `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\_secret\prod-db-password.txt`. The agent reads it into memory only (never printed); delete or rotate it after the dump. | B-01 dump + rehearsal; reset gate |
| O-2 | B-02 staging | Create a new (free) Supabase project; write its DB password to `...\_secret\staging-db-password.txt` and provide the project ref (chat or a `staging-project-ref.txt` in the same folder). | B-02; 17 journeys; SEC-012/014 staging; B-01 rehearsal venue; B-06 submission e2e |
| O-3 | B-03 authorization | After staging dry-run evidence exists, approve or reject applying `SEC-012`/`SEC-014` forward migrations to production. | B-03 |
| O-4 | R-10 pack (unchanged from s.11) | gh `delete_repo` scope decision; legacy-repo secret scanning enable/confirm-risk; rotate/vault legacy values; leaked-password protection toggle; `adi-registration.properties` origin; accept invite `mazenman890-ui`. | R-10 / SEC-019 |
| O-5 | Push decision | Local `main` is ahead (5 commits). Operator declined pushing this session; decide shipment timing. | Repository preservation (R-01 continuation) |

## Blocker status after session 12

| Blocker | Status | Blocked on |
|---|---|---|
| `B-01` | Toolchain installed + chain validated end-to-end (19/19 parity); production dump pending credential | O-1, then agent (+ staging for the rehearsal) |
| `B-02` | Operator chose the new-free-project path; provisioning pending | O-2 |
| `B-03` | Unchanged (prepared, unapplied) | O-3 (after B-02 dry-run) |
| `B-05` | Unchanged | staging |
| `B-06` | **RESOLVED - applied + verified (2026-10-19)** | Only the submission e2e via staging |
| `R-10` / `SEC-019` | Unchanged | O-4 |
| `R-13` (reset replay-safety) | Unchanged | B-01 / B-02 |
| `R-15` / `R-16` | Unchanged | staging |

Journeys remain **0/17 executed** (harness selftest 17/17 OK; execution is staging-gated).

## Decision log (session 12)

- `B-06` apply: **approved** -> applied via MCP `apply_migration`; post-apply verification PASS;
  byte-exact rollback captured (`docs/evidence/session-12-b06/`).
- `B-01` credential: **secret-file handoff** chosen (outside repo, name-only handling).
- `B-02`: **new free project** chosen (vs. authorizing the red-garden project or local Docker).
- Push: **declined** this session (kept local).
- Venue clarification: the local scratch Postgres can NOT rehearse the production dump
  (pgvector `products.embedding`, pg_cron/supabase_vault config-dump tables, pg_net);
  staging is the rehearsal venue.

## Why the remaining items are operator-gated (not agent-limited)

- `B-01`: the DB password is a credential only the operator holds; the tooling gap that
  previously blocked dump/restore is now solved and proven (portable PostgreSQL 17.8 + full
  rehearsal chain on a real scratch instance).
- `B-02`: provisioning cloud resources is a dashboard/paid-resource decision; creating
  Supabase branches via tooling requires a paid cost-confirmation and was not authorized.
- `R-10`: GitHub/OS/account-level actions are outside this workspace's reach.
- `B-03`: applying security migrations to production requires the operator's written approval
  (and by policy follows a staging dry-run, which is itself gated on `B-02`).
