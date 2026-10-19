#!/usr/bin/env node
/**
 * White-label regression gate.
 *
 * Fails (exit 1) if any live/legacy merchant identity string appears in the
 * critical white-label surfaces that this template ships to every merchant.
 * Reports (without failing) remaining legacy copies elsewhere in the apps,
 * so the backlog stays visible instead of regressing silently.
 *
 * Usage: node scripts/check-white-label.mjs
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// Live/legacy merchant identity strings that must never ship in a template.
const FORBIDDEN_PATTERNS = [
  { id: "live-brand-en", re: /united[-\s_]?pharmacies/i },
  { id: "live-brand-en-variants", re: /united[-\s_]?pharmac/i },
  { id: "live-brand-ar", re: /صيدليات\s*المتحدة/ },
  { id: "live-domain", re: /unitedpharmac(?:y|ies)\.net/i },
  { id: "live-android-package", re: /com\.unitedpharmacy/i },
  { id: "live-workspace-name", re: /motaheda/i },
  { id: "live-supabase-ref", re: /gntpxffonjvjnvadjclpl/ },
];

// Critical surfaces: strict — any hit fails the gate. These are the
// demo-facing / visual-identity surfaces that this template ships to every
// merchant; all of them are config-driven (see WHITE_LABEL_MERCHANT_SETUP.md).
const STRICT_FILES = [
  "apps/shopper-web/index.html",
  "apps/shopper-web/src/app/layout.tsx",
  "apps/shopper-web/src/app/seo.ts",
  "apps/shopper-web/src/components/LoadingOverlay.tsx",
  "apps/shopper-web/src/config/businessConfig.ts",
  "apps/shopper-web/src/app/data.ts",
  "apps/shopper-web/src/app/auth/AuthLayout.tsx",
  "apps/shopper-web/src/app/admin/AdminLayout.tsx",
  "apps/shopper-web/src/app/components/AppBootstrapOverlay.tsx",
  "apps/shopper-web/src/app/pages/About.tsx",
  "apps/shopper-web/src/app/pages/AboutMobile.tsx",
  "apps/shopper-web/src/app/pages/Home.tsx",
  "apps/shopper-web/src/app/pages/HomeMobile.tsx",
  "apps/shopper-web/src/app/pages/Notifications.tsx",
  "apps/shopper-web/src/app/pages/ProductDetails.tsx",
  "apps/shopper-web/src/app/pages/SpecialOrders.tsx",
  "apps/shopper-web/src/app/pages/SuspendedPage.tsx",
  "apps/shopper-web/src/app/pages/SuspensionLearnMore.tsx",
  "apps/shopper-web/src/services/branchesApi.ts",
  "apps/shopper-web/src/i18n/translationData.ts",
  "apps/shopper-native/src/shared/components/SplashOverlay.tsx",
  "apps/shopper-native/src/services/pushNotificationManager.ts",
  "apps/shopper-native/src/features/delivery/branches/data.ts",
  "apps/shopper-native/src/data/branchAddresses.ts",
  "apps/shopper-native/src/features/auth/api.ts",
  "packages/design-tokens/src/whiteLabel.ts",
  "packages/design-tokens/src/semantic.ts",
  "packages/design-tokens/src/legacy.ts",
  "packages/design-tokens/src/index.ts",
  "merchant.config.example.json",
  "app.json",
  "apps/shopper-native/app.json",
  "apps/shopper-native/google-services.json",
  "apps/shopper-native/setup-emulator.ps1",
  "apps/shopper-native/start-with-emulator.bat",
  "assets/web/.well-known/assetlinks.json",
  "Code.gs",
  "supabase/functions/email-webhook/index.ts",
];

// Both app.json files (repo root and apps/shopper-native) are strict surfaces:
// their name/slug/bundle IDs carry the neutral template identity
// (Cure Market / com.curemarket.app) and must never regress to a prior merchant
// identity. New merchants replace them per WHITE_LABEL_MERCHANT_SETUP.md §5.

// Soft scope: report-only scan (backlog visibility). Explicit file lists keep
// this fast and deterministic (no recursive walk over node_modules).
// NOTE: internal identifiers (storage keys, promo code) were renamed to the
// neutral template prefix during the white-label rebrand; the patterns above
// still guard against re-introducing the live merchant identity.
const SOFT_FILES = [
  "apps/shopper-native/src/i18n/locales/ar.json",
  "apps/shopper-native/src/i18n/locales/en.json",
];

function scanFile(relPath) {
  const abs = resolve(ROOT, relPath);
  if (!existsSync(abs)) return { relPath, hits: [], missing: true };
  const text = readFileSync(abs, "utf8");
  const hits = [];
  for (const { id, re } of FORBIDDEN_PATTERNS) {
    const m = text.match(re);
    if (m) hits.push({ id, sample: m[0] });
  }
  return { relPath, hits, missing: false };
}

let failed = false;
console.log("White-label gate — strict surfaces:");
for (const file of STRICT_FILES) {
  const { hits, missing } = scanFile(file);
  if (missing) {
    console.log(`  SKIP (not found): ${file}`);
    continue;
  }
  if (hits.length > 0) {
    failed = true;
    console.log(`  FAIL: ${file} → ${hits.map((h) => `${h.id} (${h.sample})`).join(", ")}`);
  } else {
    console.log(`  PASS: ${file}`);
  }
}

// (app.json coverage — previously an extra.merchant-only check — is now part
// of STRICT_FILES above, which scans the full file text.)


console.log("\nWhite-label backlog (report-only, non-failing):");
let softHits = 0;
for (const file of SOFT_FILES) {
  const { hits, missing } = scanFile(file);
  if (missing) continue;
  for (const h of hits) {
    softHits++;
    console.log(`  WARN: ${file} → ${h.id} (${h.sample})`);
  }
}
if (softHits === 0) console.log("  (no legacy strings in scanned backlog files)");

if (failed) {
  console.error("\ncheck-white-label: FAILED — live merchant identity found in a strict surface.");
  process.exit(1);
}
console.log("\ncheck-white-label: OK — strict surfaces are white-label clean.");
