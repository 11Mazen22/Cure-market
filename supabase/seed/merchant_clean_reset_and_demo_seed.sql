-- =============================================================================
-- White-Template Commerce Platform
-- Scope B: Repeatable Clean Merchant Reset & Demo Catalog Seed Script
-- =============================================================================
-- PURPOSE:
--   Provides a deterministic, FK-safe transactional reset and optional neutral
--   White-Label demo catalog seed for provisioning a clean merchant instance
--   while preserving:
--     * All schemas, tables, views, triggers, RLS policies, grants, and RPCs
--     * Storage bucket definitions (`product-images`, `prescriptions`,
--       `receipts`, `noata-ai-migration-backups`)
--     * The `noata-ai-migration-backups` bucket objects
--     * Cron job definitions (kept INACTIVE until explicitly enabled)
--
-- HARD RECOVERY GATE (MANDATORY BEFORE EXECUTION):
--   Do NOT execute this script against a live database containing production or
--   historic merchant data unless ALL of the following are verified:
--     1. Full PostgreSQL schema + data dump (`pg_dump -Fc`) completed and
--        verified via `pg_restore --list` AND test restore into an isolated DB.
--     2. Full Supabase Storage object archive verified with 100% SHA-256 match.
--     3. Session variable `app.confirm_clean_merchant_reset` is explicitly set
--        to `'VERIFIED_BACKUP_AND_RESTORE_COMPLETE'` in the executing session.
--
-- USAGE (only after Recovery Gate passes):
--   BEGIN;
--   SET LOCAL app.confirm_clean_merchant_reset = 'VERIFIED_BACKUP_AND_RESTORE_COMPLETE';
--   SET LOCAL app.seed_demo_catalog = 'true';
--   \i supabase/seed/merchant_clean_reset_and_demo_seed.sql
--   COMMIT;
-- =============================================================================

DO $$
DECLARE
  v_confirm text := current_setting('app.confirm_clean_merchant_reset', true);
  v_seed_demo text := COALESCE(current_setting('app.seed_demo_catalog', true), 'true');
BEGIN
  IF COALESCE(v_confirm, '') <> 'VERIFIED_BACKUP_AND_RESTORE_COMPLETE' THEN
    RAISE EXCEPTION
      'HARD RECOVERY GATE BLOCKED EXECUTION: You must verify a full database dump + test restore and set app.confirm_clean_merchant_reset = ''VERIFIED_BACKUP_AND_RESTORE_COMPLETE'' before running merchant_clean_reset_and_demo_seed.sql.';
  END IF;

  RAISE NOTICE 'Recovery gate confirmed. Executing FK-safe transactional merchant data reset...';

  -- ---------------------------------------------------------------------------
  -- 1. Clear operational, order, payment, notification, and customer activity
  --    tables in FK-safe dependency order (or via TRUNCATE ... CASCADE on
  --    business tables only, never touching storage.buckets or migration logs).
  -- ---------------------------------------------------------------------------
  TRUNCATE TABLE
    public.order_item_Deductions,
    public.order_items,
    public.order_status_history,
    public.order_tracking,
    public.driver_Order_Assignments,
    public.driver_location_history,
    public.delivery_proofs,
    public.return_items,
    public.returns,
    public.refunds,
    public.payment_transactions,
    public.payments,
    public.orders,
    public.cart_items,
    public.carts,
    public.prescription_items,
    public.prescriptions,
    public.loyalty_transactions,
    public.loyalty_accounts,
    public.coupon_redemptions,
    public.coupons,
    public.promotion_products,
    public.promotions,
    public.product_reviews,
    public.wishlists,
    public.search_history,
    public.Search_Analytics,
    public.analytics_events,
    public.notification_logs,
    public.notifications,
    public.push_tokens,
    public.chat_messages,
    public.chat_sessions,
    public.support_ticket_messages,
    public.support_tickets,
    public.stock_movements,
    public.inventory_batches,
    public.branch_inventory,
    public.product_embeddings,
    public.products,
    public.categories,
    public.delivery_zones,
    public.branches,
    public.addresses,
    public.audit_logs
  RESTART IDENTITY CASCADE;

  -- ---------------------------------------------------------------------------
  -- 2. Storage object metadata cleanup (preserving noata-ai-migration-backups)
  --    Note: Delete actual objects via the Storage API before removing metadata
  --    rows if resetting a pre-populated project.
  -- ---------------------------------------------------------------------------
  DELETE FROM storage.objects
  WHERE bucket_id IN ('prescriptions', 'receipts', 'product-images')
    AND bucket_id <> 'noata-ai-migration-backups';

  -- ---------------------------------------------------------------------------
  -- 3. Optional Neutral White-Label Demo Seed ("Argon Commerce")
  -- ---------------------------------------------------------------------------
  IF lower(v_seed_demo) = 'true' THEN
    RAISE NOTICE 'Seeding neutral White-Label demo catalog (Argon Commerce)...';

    INSERT INTO public.categories (id, name_en, name_ar, slug, sort_order, is_active)
    VALUES
      ('demo-cat-everyday', 'Everyday Essentials', 'الأساسيات اليومية', 'everyday-essentials', 1, true),
      ('demo-cat-wellness', 'Personal Care & Wellness', 'العناية الشخصية والعافية', 'personal-care-wellness', 2, true),
      ('demo-cat-home', 'Home & Pantry', 'المنزل والمؤن', 'home-pantry', 3, true),
      ('demo-cat-baby', 'Family & Baby Care', 'عناية الأسرة والطفل', 'family-baby-care', 4, true)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.products (
      id,
      name_en,
      name_ar,
      description_en,
      description_ar,
      price,
      category,
      category_id,
      in_stock,
      stock_quantity,
      requires_prescription,
      sku
    )
    VALUES
      (
        'demo-prod-hydration-pack',
        'Daily Electrolyte Hydration Pack (12 Sachets)',
        'عبوة ترطيب يومية بالإلكتروليت (12 كيس)',
        'Clean, citrus-infused electrolyte mix designed for everyday hydration and recovery.',
        'مزيج إلكتروليت منعش بنكهة الحمضيات مصمم للترطيب اليومي واستعادة النشاط.',
        185.00,
        'Personal Care & Wellness',
        'demo-cat-wellness',
        true,
        50,
        false,
        'ARG-WELL-001'
      ),
      (
        'demo-prod-mineral-sunscreen',
        'Broad Spectrum Mineral Sunscreen SPF 50 (50ml)',
        'واقي شمس معدني واسع الطيف SPF 50 (50 مل)',
        'Lightweight, fragrance-free mineral sunscreen for sensitive skin.',
        'واقي شمس معدني خفيف وخالٍ من العطور للبشرة الحساسة.',
        420.00,
        'Personal Care & Wellness',
        'demo-cat-wellness',
        true,
        35,
        false,
        'ARG-WELL-002'
      ),
      (
        'demo-prod-first-aid-kit',
        'Compact Home & Travel First Aid Kit (42 Pieces)',
        'حقيبة إسعافات أولية مدمجة للمنزل والسفر (42 قطعة)',
        'Organized essentials kit with sterile dressings, antiseptic wipes, and digital thermometer.',
        'حقيبة منظمة تحتوي على ضمادات معقمة ومناديل مطهرة ومقياس حرارة رقمي.',
        650.00,
        'Everyday Essentials',
        'demo-cat-everyday',
        true,
        20,
        false,
        'ARG-ESS-001'
      ),
      (
        'demo-prod-organic-chamomile',
        'Organic Whole Chamomile Herbal Infusion (30 Bags)',
        'شاي أعشاب البابونج العضوي الكامل (30 كيس)',
        'Soothing caffeine-free herbal infusion sourced from whole chamomile blossoms.',
        'مشروب عشبي مهدئ خالٍ من الكافيين من أزهار البابونج الكاملة.',
        140.00,
        'Home & Pantry',
        'demo-cat-home',
        true,
        65,
        false,
        'ARG-HOME-001'
      ),
      (
        'demo-prod-gentle-baby-wash',
        'Hypoallergenic Oat & Calendula Baby Wash (400ml)',
        'غسول أطفال لطيف بالشوفان والكاليندولا (400 مل)',
        'Tear-free, dermatologist-tested cleanser formulated for delicate skin.',
        'غسول لطيف لا يسبب الدموع ومختبر من أطباء الجلدية للبشرة الرقيقة.',
        295.00,
        'Family & Baby Care',
        'demo-cat-baby',
        true,
        40,
        false,
        'ARG-BABY-001'
      )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
