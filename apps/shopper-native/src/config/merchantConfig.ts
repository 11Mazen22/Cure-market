import Constants from "expo-constants";
import { useMemo } from "react";
import {
  resolveMerchantBrandConfig,
  type MerchantBrandConfig,
  type PartialMerchantBrandConfig,
} from "@pharmacy/design-tokens";
import { getStoredLanguage } from "@/i18n";

let runtimeOverride: PartialMerchantBrandConfig | null = null;

function readEnvString(key: string): string | undefined {
  const val = process.env[key];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
}

function readEnvNumber(key: string): number | undefined {
  const raw = readEnvString(key);
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function readEnvBool(key: string): boolean | undefined {
  const raw = readEnvString(key)?.toLowerCase();
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return undefined;
}

function readExtraMerchantConfig(): PartialMerchantBrandConfig {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  const merchant = (extra.merchant ?? {}) as PartialMerchantBrandConfig;

  return {
    merchantId: readEnvString("EXPO_PUBLIC_MERCHANT_ID") ?? merchant.merchantId,
    nameAr: readEnvString("EXPO_PUBLIC_MERCHANT_NAME_AR") ?? merchant.nameAr,
    nameEn: readEnvString("EXPO_PUBLIC_MERCHANT_NAME_EN") ?? merchant.nameEn,
    taglineAr: readEnvString("EXPO_PUBLIC_MERCHANT_TAGLINE_AR") ?? merchant.taglineAr,
    taglineEn: readEnvString("EXPO_PUBLIC_MERCHANT_TAGLINE_EN") ?? merchant.taglineEn,
    logoUrl: readEnvString("EXPO_PUBLIC_MERCHANT_LOGO_URL") ?? merchant.logoUrl,
    colors: {
      ...merchant.colors,
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_PRIMARY_COLOR")
        ? { primary: readEnvString("EXPO_PUBLIC_MERCHANT_PRIMARY_COLOR") }
        : {}),
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_PRIMARY_LIGHT_COLOR")
        ? { primaryLight: readEnvString("EXPO_PUBLIC_MERCHANT_PRIMARY_LIGHT_COLOR") }
        : {}),
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_PRIMARY_DARK_COLOR")
        ? { primaryDark: readEnvString("EXPO_PUBLIC_MERCHANT_PRIMARY_DARK_COLOR") }
        : {}),
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_ACCENT_COLOR")
        ? { accent: readEnvString("EXPO_PUBLIC_MERCHANT_ACCENT_COLOR") }
        : {}),
    },
    contact: {
      ...merchant.contact,
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_SUPPORT_PHONE")
        ? { supportPhone: readEnvString("EXPO_PUBLIC_MERCHANT_SUPPORT_PHONE") }
        : {}),
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_WHATSAPP_PHONE")
        ? { whatsappPhone: readEnvString("EXPO_PUBLIC_MERCHANT_WHATSAPP_PHONE") }
        : {}),
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_SUPPORT_EMAIL")
        ? { supportEmail: readEnvString("EXPO_PUBLIC_MERCHANT_SUPPORT_EMAIL") }
        : {}),
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_WEBSITE_URL")
        ? { websiteUrl: readEnvString("EXPO_PUBLIC_MERCHANT_WEBSITE_URL") }
        : {}),
    },
    currency: {
      ...merchant.currency,
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_CURRENCY_CODE")
        ? { code: readEnvString("EXPO_PUBLIC_MERCHANT_CURRENCY_CODE") }
        : {}),
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_AR")
        ? { symbolAr: readEnvString("EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_AR") }
        : {}),
      ...(readEnvString("EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_EN")
        ? { symbolEn: readEnvString("EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_EN") }
        : {}),
      ...(readEnvNumber("EXPO_PUBLIC_MERCHANT_FREE_DELIVERY_THRESHOLD") !== undefined
        ? { freeDeliveryThreshold: readEnvNumber("EXPO_PUBLIC_MERCHANT_FREE_DELIVERY_THRESHOLD") }
        : {}),
    },
    features: {
      ...merchant.features,
      ...(readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_PRESCRIPTIONS") !== undefined
        ? { enablePrescriptions: readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_PRESCRIPTIONS") }
        : {}),
      ...(readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_MANUAL_PAYMENTS") !== undefined
        ? { enableManualPayments: readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_MANUAL_PAYMENTS") }
        : {}),
      ...(readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_PROMO_CODES") !== undefined
        ? { enablePromoCodes: readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_PROMO_CODES") }
        : {}),
      ...(readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_LOYALTY") !== undefined
        ? { enableLoyalty: readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_LOYALTY") }
        : {}),
      ...(readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_DRIVER_APPLICATION") !== undefined
        ? { enableDriverApplication: readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_DRIVER_APPLICATION") }
        : {}),
      ...(readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_AI_ASSISTANT") !== undefined
        ? { enableAiAssistant: readEnvBool("EXPO_PUBLIC_MERCHANT_ENABLE_AI_ASSISTANT") }
        : {}),
    },
  };
}

/**
 * Returns the active, validated `MerchantBrandConfig` for the current deployment.
 * Always returns safe defaults if optional merchant fields are omitted or invalid.
 */
export function getMerchantConfig(): MerchantBrandConfig {
  const base = readExtraMerchantConfig();
  if (!runtimeOverride) {
    return resolveMerchantBrandConfig(base);
  }
  return resolveMerchantBrandConfig({
    ...base,
    ...runtimeOverride,
    colors: { ...base.colors, ...runtimeOverride.colors },
    contact: { ...base.contact, ...runtimeOverride.contact },
    currency: { ...base.currency, ...runtimeOverride.currency },
    features: { ...base.features, ...runtimeOverride.features },
  });
}

/**
 * Test-only helper to override merchant configuration in unit tests.
 */
export function __setMerchantConfigOverrideForTests(
  override: PartialMerchantBrandConfig | null,
): void {
  runtimeOverride = override;
}

/**
 * Returns the localized merchant display name for the current or specified language.
 */
export function getMerchantBrandName(locale?: "ar" | "en", _merchant?: unknown): string {
  const cfg = getMerchantConfig();
  const lang = locale ?? getStoredLanguage();
  return lang === "ar" ? cfg.nameAr : cfg.nameEn;
}

/**
 * Returns the localized merchant tagline for the current or specified language.
 */
export function getMerchantTagline(locale?: "ar" | "en"): string {
  const cfg = getMerchantConfig();
  const lang = locale ?? getStoredLanguage();
  return lang === "ar" ? cfg.taglineAr : cfg.taglineEn;
}

/**
 * Builds a properly encoded WhatsApp deep link using the configured merchant WhatsApp number.
 */
export function getWhatsAppUrl(prefilledMessage?: string, _contact?: unknown): string {
  const { whatsappPhone } = getMerchantConfig().contact;
  const digits = whatsappPhone.replace(/[^\d]/g, "");
  if (!prefilledMessage || prefilledMessage.trim().length === 0) {
    return `https://wa.me/${digits}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(prefilledMessage.trim())}`;
}

/**
 * Builds a `tel:` URI for the configured merchant support phone number.
 */
export function getSupportPhoneUrl(_contact?: unknown): string {
  const { supportPhone } = getMerchantConfig().contact;
  const cleaned = supportPhone.replace(/[^\d+]/g, "");
  return `tel:${cleaned}`;
}

/**
 * Builds a `mailto:` URI for the configured merchant support email.
 */
export function getSupportEmailUrl(subject?: string): string {
  const { supportEmail } = getMerchantConfig().contact;
  if (!subject || subject.trim().length === 0) {
    return `mailto:${supportEmail}`;
  }
  return `mailto:${supportEmail}?subject=${encodeURIComponent(subject.trim())}`;
}

/**
 * React hook returning the resolved `MerchantBrandConfig` alongside localized
 * convenience properties (`brandName`, `tagline`, `currencySymbol`).
 */
export function useMerchantConfig() {
  const lang = getStoredLanguage();
  return useMemo(() => {
    const config = getMerchantConfig();
    return {
      ...config,
      brandName: lang === "ar" ? config.nameAr : config.nameEn,
      tagline: lang === "ar" ? config.taglineAr : config.taglineEn,
      currencySymbol: lang === "ar" ? config.currency.symbolAr : config.currency.symbolEn,
    };
  }, [lang]);
}
