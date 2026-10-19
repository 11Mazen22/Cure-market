# RESET DATA MANIFEST

**Status: PREPARED — NOT EXECUTED.** Execution remains gate-closed: `B-01` verified backup/restore
rehearsal, `B-02` staging dry-run, target-environment verification, reviewed deletion manifest, and
explicit owner approval. Script revision **r3** (2026-10-19, session 6) fixed the only two FK gaps found
by live audit and strengthened the gates — details in §1.1 below. Revision **r5** (2026-10-19,
session 10) adds the fail-closed cron dependency guard — details in §1.2 below (r4 added the target
fingerprint block, unchanged).
**Assessment date:** 2026-10-19 (session 5 counts; session-6 FK/trigger/job audit; session-10 cron
dependency audit — §1.2). All counts below are
**exact `count(*)` reads via the Supabase MCP against the live project `gntpxffonjvnvadjclpl` — read-only,
no DDL/DML**.

**Related:** `POST_RESET_VALIDATION.md` · `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md` ·
`supabase/seed/merchant_clean_reset_v2_prepared.sql` (prepared script, never executed) ·
`supabase/seed/merchant_clean_reset_and_demo_seed.sql` (original — found stale, see §4).

---

## 1. Purpose

A “clean merchant reset” removes the previous tenant’s **business data** while preserving the
**application**: schema, migrations, RLS policies/grants, RPCs, storage-bucket definitions,
notification templates, cron definitions, and platform configuration. This manifest is the
authoritative inventory + classification that a future reset will follow, and the audit trail for
why the original script must not be run as-is.

### 1.1 Session-6 live audit (2026-10-19, read-only) — script revision r3 (re-verified session 8: 66/66 truncate targets resolve, 0 truncate triggers, business cron inactive; not executed)

**FK integrity.** All 79 relation names in Blocks A/B/C resolve on the live schema. Exactly two FK
references pointed from *outside* a truncated block *into* Block A — these would make the default-scope
`TRUNCATE` fail atomically (TRUNCATE ignores FK `ON DELETE` actions and requires the referencing table
to be included in the same statement):

| Gap | Fix in r3 |
| :--- | :--- |
| `coupon_redemptions → orders` (`coupon_redemptions` was listed only in the commented Block B) | Moved to Block A (transactional record, not catalog config; **0 rows live** at audit time). Open merchant decision documented in-script: `coupon_batches.redeemed_count` is *not* auto-reset. |
| `inventory_reservations → orders` (`order_id`, nullable, `ON DELETE SET NULL`) | Block A now runs `update public.inventory_reservations set order_id = null where order_id is not null;` before truncation (6 rows carried links at audit: 2 `committed` + 4 `released`). The ledger rows — which back the kept `inventory_state` counters — survive. |

**Trigger audit.** No `TRUNCATE`-statement triggers exist on any of the 79 target relations
(`NO_TRUNCATE_TRIGGERS`).

**Background-job audit.** Live `cron.job`: jobs 6–11 (reservation expiry, auto-dispatch, driver-location
cleanup, storage-integrity audit, embeddings tick) are **inactive**; only job 12
(`cleanup-completed-cron-history`, hourly) is active and touches no business table.

**Gate upgrade (r3).** `wt.target_env` must be `staging` or `live`; live additionally requires
`wt.confirm_clean_reset = 'CONFIRMED-VERIFIED-BACKUP-LIVE-REHEARSED'`,
`wt.confirm_recovery_sha256` (64-hex SHA-256 of the verified dump) and `wt.confirm_owner_approval`
(≥8 chars). The script prints a per-table deletion manifest (`reset-manifest <table> = <n>`, 66 tables)
before truncation — capture that output as the reviewed-manifest evidence. The procedural preconditions
(target-environment verification, restore rehearsal, manifest review, owner approval, freeze window)
remain in the script header and are the actual authorization chain; the session-variable gate is an
acknowledgment only.

**Reservation state snapshot at audit:** 326 rows total — `expired` 232, `released` 82, `committed` 11,
`reserved` 1 (the single `reserved` row has no future expiry — stale). Rows linked to orders: 6
(`committed` 2, `released` 4).

### 1.2 Session-10 cron dependency audit (2026-10-19, read-only) — script revision r5

Live `cron.job` holds **6 jobs**; only `cleanup-completed-cron-history` (hourly history prune, no
business tables) is active. Structural audit of every job command (value-free: counts/booleans only —
no UUID values captured in this document):

| Job | Name | Schedule | State | Hardcoded UUIDs | Command shape (UUID redacted) |
| ---: | :--- | :--- | :--- | ---: | :--- |
| 6 | `expire-stale-reservations` | `*/15 * * * *` | inactive | 1 | `SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims = '{"sub":"<uuid>","role":"authenticated"}'; SELECT expire_stale_reservations(500);` |
| 7 | `auto-dispatch-tick` | `20 seconds` | inactive | 1 | same impersonation pattern → `SELECT auto_dispatch_tick();` |
| 9 | `cleanup-stale-driver-locations` | `30 3 * * *` | inactive | 0 | no JWT/apikey/http fragments |
| 10 | `audit-prescription-storage-integrity` | `17 3 * * *` | inactive | 0 | no JWT/apikey/http fragments |
| 11 | `generate-embeddings-tick` | `*/2 * * * *` | inactive | 0 | no JWT/apikey/http fragments |
| 12 | `cleanup-completed-cron-history` | `23 * * * *` | **active** | 0 | history prune only; touches no business table |

**Hardcoded identity dependency (jobs 6 + 7):** both impersonate the **same** identity; it resolves to
an existing `profiles` row and `auth.users` row (role `admin`, status `Active`, no branch, not banned,
not deleted at audit). Response posture:

1. **Fail-closed guard (script r5):** before any mutation the script now refuses to run while any job
   other than `cleanup-completed-cron-history` is active (override: `wt.allow_active_business_jobs =
   'true'`), and prints a read-only **CRON DEPENDENCY REPORT** (job / identity / resolution counts; no
   UUIDs printed). Checks: `POST_RESET_VALIDATION.md` §0b.
2. **Preservation:** the identity is staff, and Block D deletes only customer accounts — it survives a
   default-scope reset. Do not delete, demote, or ban it (including via the admin UI's
   permanent-deletion flow) without first re-pointing jobs 6/7; a job referencing a missing identity
   fails at runtime when re-enabled.
3. **Re-enable horizon:** before the new tenant re-enables reservation expiry / auto-dispatch, confirm
   the impersonated identity still exists and carries the permissions the RPCs check; re-point the jobs
   to a tenant-appropriate admin identity if the platform admin changes.
4. **Discovery (value-safe):**
   `select jobid, jobname from cron.job where command like '%request.jwt.claims%';` — then the §0b
   checks in `POST_RESET_VALIDATION.md`.

## 2. Live inventory (exact counts, 2026-10-19)

94 tables exist in `public` (including Prisma-managed quoted tables and `_prisma_migrations`).
Counted business/config data:

| Table | Rows | Table | Rows |
| :--- | ---: | :--- | ---: |
| `orders` | 30 | `order_items` | 81 |
| `order_status_history` | 182 | `cancellations` | 5 |
| `order_prescriptions` | 0 | `prescriptions` | **7** |
| `prescription_review_history` | 10 | `refill_requests` | 0 |
| `return_requests` / `return_items` / `return_timeline` | 0 / 0 / 0 | `refunds` | 4 |
| `products` | **8,283** | `inventory_state` | 8,283 |
| `inventory_reservations` | 326 | `stock_movements` | 661 |
| `inventory` (legacy, unused) | 0 | `profiles` | 24 |
| `addresses` | 13 | `cart_items` | 10 |
| `favorites` | 0 | `wishlist_items` | 4 |
| `search_events` | 416 | `notifications` | 924 |
| `notification_outbox` | 892 | `notification_delivery_attempts` | 988 |
| `notification_tokens` | 29 | `admin_audit_log` | 96 |
| `user_suspensions` | 1 | `user_deletion_log` | 16 |
| `delivery_assignments` | 55 | `integration_events` | 0 |
| `coupons` | 1 | `coupon_batches` / `coupon_redemptions` | 0 / 0 |
| `promotions` / `promotion_products` | 1 / 1 | `loyalty_accounts` | 5 |
| `loyalty_ledger` / `loyalty_wallets` / `loyalty_point_awards` | 12 / 5 / 12 | `reward_tiers` | 4 |
| `special_order_requests` | 0 | `special_orders` | 0 |
| `dependents`, `medication_reminders`, `dose_logs`, `allergies`, `conditions`, `insurance_cards` | 0 each | `product_reviews`, `review_helpful_votes`, `drug_interactions` | 0 each |
| `Branch` | **6** | `DeliveryZone` | **24** |
| `pharmacies` (placeholder) | 0 | `_prisma_migrations` | preserved |

## 3. Classification

| Class | Examples | Reset treatment |
| :--- | :--- | :--- |
| **A. Transactional business data** | orders & history, returns, refunds, prescriptions & review history, refills, notifications pipeline, delivery assignments/issues, special orders, customer care data (addresses, cart/wishlist/favorites, dependents, reminders), loyalty/referral/gift activity, search events, CRM reports, suspensions/deletion log, sms campaigns | **Truncate** (Block A of the prepared script) |
| **B. Catalog & stock** (merchant decision) | `products`, `inventory_state`, `inventory_reservations`, `stock_movements`, `inventory`, promotions/coupons + redemptions | **Truncate only if the new tenant brings its own catalog** (Block B, commented by default) |
| **C. Push tokens & device rows** (merchant decision) | `notification_tokens`, `NotificationToken/Log`, `user_devices` | **Truncate if customer devices are not carried over** (Block C, commented) |
| **D. Identities** | customer `profiles` + their `auth.users` | **Operator procedure via Supabase Admin API after SQL reset** — never blind SQL deletes on `auth.*` |
| **E. Preserved (platform/config)** | schema & migrations, RLS/grants, RPCs, `Branch`/`DeliveryZone` (re-seeded/edited by operator), `reward_tiers/campaigns/rules`, `loyalty_config`, `gift_catalog/inventory`, `search_synonyms`, `notification_templates`, `admin_audit_log`, storage-bucket definitions (`prescriptions`, `product-images`, `receipts`, `noata-ai-migration-backups`) incl. the `noata-ai-migration-backups` objects, cron definitions (kept inactive until enabled) | **Never truncated** |
| **F. Storage objects** | prescription images, product images, receipts in the buckets | **Not touched by SQL** — cleaned separately via Storage API/dashboard with an object listing step in `POST_RESET_VALIDATION.md` |

## 4. Why the original script must not run (evidence)

`supabase/seed/merchant_clean_reset_and_demo_seed.sql` references **legacy objects that do not exist
in the live schema** (verified absent, `to_regclass` → NULL, 2026-10-19):

`returns`, `branches`, `delivery_zones`, `payments`, `payment_transactions`, `order_item_Deductions`,
`order_tracking`, `prescription_items`, `loyalty_transactions`, `notification_logs`, `push_tokens`,
`analytics_events`, `audit_logs`, `product_embeddings`, `search_history`, `Search_Analytics`,
`support_tickets`, `support_ticket_messages`, `chat_sessions`, `chat_messages`, `inventory_batches`,
`branch_inventory`, `wishlists`, `delivery_proofs`.

Live equivalents: `return_requests/return_items/return_timeline`, `Branch`/`DeliveryZone`,
`refunds`, `orders`, `prescriptions` + `prescription_review_history`, `loyalty_ledger/loyalty_wallets`,
`notifications`, `notification_tokens`, `search_events`, `admin_audit_log`, `stock_movements`.

Consequences if executed as-is: the first `TRUNCATE`/`DELETE` naming a missing table aborts the whole
transaction (fail-safe, no partial wipe) — but it is useless as a procedure. It also seeds an
“Argon”-branded demo catalog, which is **rejected** for this white-label workspace (see the
white-label gate). **Do not run it. Use the prepared v2 script instead (never executed yet).**

## 5. Reconciled reset proposal

`supabase/seed/merchant_clean_reset_v2_prepared.sql` (PREPARED — NOT EXECUTED) implements:
- a session-variable hard gate (`wt.confirm_clean_reset` must equal `CONFIRMED-VERIFIED-BACKUP`),
- a fail-closed cron dependency guard (r5): refuses to run while business-mutating cron jobs are
  active and reports hardcoded-identity dependencies (counts only; §1.2),
- Block A (transactional data) inside a single transaction,
- Blocks B and C (catalog / devices) commented out pending the operator’s merchant decision,
- **no `CASCADE` on any `TRUNCATE`** — by design: if a FK-referencing table is missing from a block,
  the statement fails atomically and names the table; never switch to `CASCADE` blindly,
- explicit instructions for Block D (customer accounts, via Admin API) in comments.

## 6. Execution preconditions (all mandatory)

1. `B-01` closed: fresh `pg_dump -Fc` of the live project **plus a verified restore rehearsal**; dump hash + restore evidence recorded.
2. `B-02` closed: staging instance available; v2 script dry-run there with post-reset validation evidence.
3. Operator wrote approval naming the target project (`gntpxffonjvnvadjclpl` or its replacement).
4. Freeze window: merchant notified; checkout/writes quiesced; notification sends paused.
5. Post-reset validation executed immediately (`POST_RESET_VALIDATION.md`), evidence archived.

## 7. Post-reset bootstrap

- Re-seed neutral white-label catalog only (no Argon branding; see `WHITE_LABEL_MERCHANT_SETUP.md`).
- Re-seed/review `Branch`/`DeliveryZone` (kept through reset; verify polygons still match the operation).
- Staff identities preserved; customer identities removed per Block D procedure.
- Cron jobs reviewed and explicitly enabled only per operator decision — verify the impersonated tick
  identity still resolves (§1.2) before re-enabling jobs 6/7.
- Storage objects: list + purge orphaned merchant objects per bucket; keep bucket definitions.

## 8. Change log

| Date | Change |
| :--- | :--- |
| 2026-10-19 | Initial manifest (session 5): live counts, classification, stale-script evidence, prepared v2 script drafting, validation split to `POST_RESET_VALIDATION.md`. |
| 2026-10-19 (s6) | r3 additions: FK gap fixes (`coupon_redemptions` → Block A; reservation order links cleared), gate strengthening, per-table deletion manifest — §1.1. |
| 2026-10-19 (s9) | r4: target-fingerprint NOTICE block (script header); no scope changes. |
| 2026-10-19 (s10) | r5: fail-closed cron dependency guard + hardcoded-identity dependency audit and preservation rules — §1.2; `POST_RESET_VALIDATION.md` §0b checks. |
