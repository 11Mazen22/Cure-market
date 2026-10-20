import { getMerchantConfig } from "../config/merchantConfig";

function readStringEnv(key: string): string {
  // Cast to a plain index type so TypeScript allows dynamic bracket access.
  const value = (import.meta.env as Record<string, string | undefined>)[key];
  return typeof value === "string" ? value.trim() : "";
}

function readNumberEnv(key: string, fallback: number): number {
  const value = readStringEnv(key);

  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

// ─── Catalog CSV URL ────────────────────────────────────────────────────────
// Retained for legacy reference only – the shopper catalog now fetches directly
// from Supabase. This URL is no longer used in the active data pipeline.
const catalogCsvUrl = readStringEnv("VITE_CATALOG_CSV_URL");

// Changed: googleSheetsApiUrl is retained for backward compat but is no longer
// required – the catalog now reads directly from the Supabase `products` table.
const googleSheetsApiUrl = readStringEnv("VITE_GOOGLE_SHEETS_API_URL");
const defaultSearchApi =
  typeof window !== "undefined" ? window.location.origin : "";

// ─── White-label store identity ─────────────────────────────────────────────
// The canonical merchant profile is resolved by merchantConfig (VITE_MERCHANT_*
// with the shared neutral defaults). VITE_STORE_* remains as a legacy override
// for deployments that predate the resolver, so both paths render one identity.
const merchantConfig = getMerchantConfig();
const storeName = readStringEnv("VITE_STORE_NAME") || merchantConfig.nameEn;
const storeNameAr = readStringEnv("VITE_STORE_NAME_AR") || merchantConfig.nameAr;
const storeTagline = readStringEnv("VITE_STORE_TAGLINE") || merchantConfig.taglineEn;
const storeTaglineAr = readStringEnv("VITE_STORE_TAGLINE_AR") || merchantConfig.taglineAr;
const storeCurrency = readStringEnv("VITE_STORE_CURRENCY") || merchantConfig.currency.code;
const storeDefaultLocale = readStringEnv("VITE_STORE_DEFAULT_LOCALE") || "ar";

export const publicEnv = {
  catalogCsvUrl,
  googleSheetsApiUrl,
  apiBase: readStringEnv("VITE_API_BASE"),
  deliveryMinMinutes: readNumberEnv("VITE_DELIVERY_MIN_MINUTES", 15),
  deliveryMaxMinutes: readNumberEnv("VITE_DELIVERY_MAX_MINUTES", 30),
  shippingMatrixJson: readStringEnv("VITE_SHIPPING_MATRIX_JSON"),
  supabaseAnonKey: readStringEnv("VITE_SUPABASE_ANON_KEY"),
  supabaseUrl: readStringEnv("VITE_SUPABASE_URL"),
  /** Base URL for search suggestions (falls back to current origin). */
  searchApiBase: readStringEnv("VITE_SEARCH_API_BASE") || defaultSearchApi,
  web3formsAccessKey: readStringEnv("VITE_WEB3FORMS_ACCESS_KEY"),
  // White-label identity (see VITE_STORE_* in .env.example).
  storeName,
  storeNameAr,
  storeTagline,
  storeTaglineAr,
  storeLogoUrl: readStringEnv("VITE_STORE_LOGO_URL") || merchantConfig.logoUrl || "",
  storeSupportEmail: readStringEnv("VITE_STORE_SUPPORT_EMAIL") || merchantConfig.contact.supportEmail,
  storeSupportPhone: readStringEnv("VITE_STORE_SUPPORT_PHONE") || merchantConfig.contact.supportPhone,
  storeCurrency,
  storeDefaultLocale,
} as const;

export function getPublicEnvValidationErrors(): string[] {
  const errors: string[] = [];

  // Catalog CSV URL must be a valid URL when provided.
  if (publicEnv.catalogCsvUrl) {
    try {
      new URL(publicEnv.catalogCsvUrl);
    } catch {
      errors.push("VITE_CATALOG_CSV_URL must be a valid URL.");
    }
  }

  // Delivery window sanity check.
  if (publicEnv.deliveryMinMinutes > publicEnv.deliveryMaxMinutes) {
    errors.push(
      "VITE_DELIVERY_MIN_MINUTES cannot exceed VITE_DELIVERY_MAX_MINUTES.",
    );
  }

  // Shipping matrix must be a valid JSON array when provided.
  if (publicEnv.shippingMatrixJson) {
    try {
      const parsed = JSON.parse(publicEnv.shippingMatrixJson);

      if (!Array.isArray(parsed)) {
        errors.push("VITE_SHIPPING_MATRIX_JSON must be a JSON array.");
      }
    } catch {
      errors.push("VITE_SHIPPING_MATRIX_JSON must be valid JSON.");
    }
  }

  // Store branding: optional logo URL must be a valid absolute URL when set.
  if (publicEnv.storeLogoUrl) {
    try {
      new URL(publicEnv.storeLogoUrl);
    } catch {
      errors.push("VITE_STORE_LOGO_URL must be a valid URL.");
    }
  }

  if (!["ar", "en"].includes(publicEnv.storeDefaultLocale)) {
    errors.push('VITE_STORE_DEFAULT_LOCALE must be "ar" or "en".');
  }

  // Supabase: both vars must be provided and valid for client initialization.
  if (!publicEnv.supabaseUrl || !publicEnv.supabaseAnonKey) {
    errors.push(
      "Missing Supabase configuration: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are required.",
    );
  } else {
    try {
      new URL(publicEnv.supabaseUrl);
    } catch {
      errors.push("VITE_SUPABASE_URL must be a valid URL.");
    }
  }

  return errors;
}
