import {
  resolveMerchantBrandConfig,
  type MerchantBrandConfig,
  type PartialMerchantBrandConfig,
} from "@pharmacy/design-tokens";

let runtimeOverride: PartialMerchantBrandConfig | null = null;

function readViteEnvString(viteKey: string, expoFallbackKey?: string): string | undefined {
  const env = (import.meta as unknown as { env?: Record<string, unknown> }).env ?? {};
  const raw = env[viteKey] ?? (expoFallbackKey ? env[expoFallbackKey] : undefined);
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : undefined;
}

function readViteEnvNumber(viteKey: string, expoFallbackKey?: string): number | undefined {
  const raw = readViteEnvString(viteKey, expoFallbackKey);
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function readViteEnvBool(viteKey: string, expoFallbackKey?: string): boolean | undefined {
  const raw = readViteEnvString(viteKey, expoFallbackKey)?.toLowerCase();
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return undefined;
}

function readWebMerchantEnvConfig(): PartialMerchantBrandConfig {
  return {
    merchantId: readViteEnvString("VITE_MERCHANT_ID", "EXPO_PUBLIC_MERCHANT_ID"),
    nameAr: readViteEnvString("VITE_MERCHANT_NAME_AR", "EXPO_PUBLIC_MERCHANT_NAME_AR"),
    nameEn: readViteEnvString("VITE_MERCHANT_NAME_EN", "EXPO_PUBLIC_MERCHANT_NAME_EN"),
    taglineAr: readViteEnvString("VITE_MERCHANT_TAGLINE_AR", "EXPO_PUBLIC_MERCHANT_TAGLINE_AR"),
    taglineEn: readViteEnvString("VITE_MERCHANT_TAGLINE_EN", "EXPO_PUBLIC_MERCHANT_TAGLINE_EN"),
    logoUrl: readViteEnvString("VITE_MERCHANT_LOGO_URL", "EXPO_PUBLIC_MERCHANT_LOGO_URL"),
    colors: {
      ...(readViteEnvString("VITE_MERCHANT_PRIMARY_COLOR", "EXPO_PUBLIC_MERCHANT_PRIMARY_COLOR")
        ? { primary: readViteEnvString("VITE_MERCHANT_PRIMARY_COLOR", "EXPO_PUBLIC_MERCHANT_PRIMARY_COLOR") }
        : {}),
      ...(readViteEnvString("VITE_MERCHANT_PRIMARY_LIGHT_COLOR", "EXPO_PUBLIC_MERCHANT_PRIMARY_LIGHT_COLOR")
        ? { primaryLight: readViteEnvString("VITE_MERCHANT_PRIMARY_LIGHT_COLOR", "EXPO_PUBLIC_MERCHANT_PRIMARY_LIGHT_COLOR") }
        : {}),
      ...(readViteEnvString("VITE_MERCHANT_PRIMARY_DARK_COLOR", "EXPO_PUBLIC_MERCHANT_PRIMARY_DARK_COLOR")
        ? { primaryDark: readViteEnvString("VITE_MERCHANT_PRIMARY_DARK_COLOR", "EXPO_PUBLIC_MERCHANT_PRIMARY_DARK_COLOR") }
        : {}),
      ...(readViteEnvString("VITE_MERCHANT_ACCENT_COLOR", "EXPO_PUBLIC_MERCHANT_ACCENT_COLOR")
        ? { accent: readViteEnvString("VITE_MERCHANT_ACCENT_COLOR", "EXPO_PUBLIC_MERCHANT_ACCENT_COLOR") }
        : {}),
    },
    contact: {
      ...(readViteEnvString("VITE_MERCHANT_SUPPORT_PHONE", "EXPO_PUBLIC_MERCHANT_SUPPORT_PHONE")
        ? { supportPhone: readViteEnvString("VITE_MERCHANT_SUPPORT_PHONE", "EXPO_PUBLIC_MERCHANT_SUPPORT_PHONE") }
        : {}),
      ...(readViteEnvString("VITE_MERCHANT_WHATSAPP_PHONE", "EXPO_PUBLIC_MERCHANT_WHATSAPP_PHONE")
        ? { whatsappPhone: readViteEnvString("VITE_MERCHANT_WHATSAPP_PHONE", "EXPO_PUBLIC_MERCHANT_WHATSAPP_PHONE") }
        : {}),
      ...(readViteEnvString("VITE_MERCHANT_SUPPORT_EMAIL", "EXPO_PUBLIC_MERCHANT_SUPPORT_EMAIL")
        ? { supportEmail: readViteEnvString("VITE_MERCHANT_SUPPORT_EMAIL", "EXPO_PUBLIC_MERCHANT_SUPPORT_EMAIL") }
        : {}),
      ...(readViteEnvString("VITE_MERCHANT_WEBSITE_URL", "EXPO_PUBLIC_MERCHANT_WEBSITE_URL")
        ? { websiteUrl: readViteEnvString("VITE_MERCHANT_WEBSITE_URL", "EXPO_PUBLIC_MERCHANT_WEBSITE_URL") }
        : {}),
    },
    currency: {
      ...(readViteEnvString("VITE_MERCHANT_CURRENCY_CODE", "EXPO_PUBLIC_MERCHANT_CURRENCY_CODE")
        ? { code: readViteEnvString("VITE_MERCHANT_CURRENCY_CODE", "EXPO_PUBLIC_MERCHANT_CURRENCY_CODE") }
        : {}),
      ...(readViteEnvString("VITE_MERCHANT_CURRENCY_SYMBOL_AR", "EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_AR")
        ? { symbolAr: readViteEnvString("VITE_MERCHANT_CURRENCY_SYMBOL_AR", "EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_AR") }
        : {}),
      ...(readViteEnvString("VITE_MERCHANT_CURRENCY_SYMBOL_EN", "EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_EN")
        ? { symbolEn: readViteEnvString("VITE_MERCHANT_CURRENCY_SYMBOL_EN", "EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_EN") }
        : {}),
      ...(readViteEnvNumber("VITE_MERCHANT_FREE_DELIVERY_THRESHOLD", "EXPO_PUBLIC_MERCHANT_FREE_DELIVERY_THRESHOLD") !== undefined
        ? { freeDeliveryThreshold: readViteEnvNumber("VITE_MERCHANT_FREE_DELIVERY_THRESHOLD", "EXPO_PUBLIC_MERCHANT_FREE_DELIVERY_THRESHOLD") }
        : {}),
    },
    features: {
      ...(readViteEnvBool("VITE_MERCHANT_ENABLE_PRESCRIPTIONS", "EXPO_PUBLIC_MERCHANT_ENABLE_PRESCRIPTIONS") !== undefined
        ? { enablePrescriptions: readViteEnvBool("VITE_MERCHANT_ENABLE_PRESCRIPTIONS", "EXPO_PUBLIC_MERCHANT_ENABLE_PRESCRIPTIONS") }
        : {}),
      ...(readViteEnvBool("VITE_MERCHANT_ENABLE_MANUAL_PAYMENTS", "EXPO_PUBLIC_MERCHANT_ENABLE_MANUAL_PAYMENTS") !== undefined
        ? { enableManualPayments: readViteEnvBool("VITE_MERCHANT_ENABLE_MANUAL_PAYMENTS", "EXPO_PUBLIC_MERCHANT_ENABLE_MANUAL_PAYMENTS") }
        : {}),
      ...(readViteEnvBool("VITE_MERCHANT_ENABLE_PROMO_CODES", "EXPO_PUBLIC_MERCHANT_ENABLE_PROMO_CODES") !== undefined
        ? { enablePromoCodes: readViteEnvBool("VITE_MERCHANT_ENABLE_PROMO_CODES", "EXPO_PUBLIC_MERCHANT_ENABLE_PROMO_CODES") }
        : {}),
      ...(readViteEnvBool("VITE_MERCHANT_ENABLE_LOYALTY", "EXPO_PUBLIC_MERCHANT_ENABLE_LOYALTY") !== undefined
        ? { enableLoyalty: readViteEnvBool("VITE_MERCHANT_ENABLE_LOYALTY", "EXPO_PUBLIC_MERCHANT_ENABLE_LOYALTY") }
        : {}),
      ...(readViteEnvBool("VITE_MERCHANT_ENABLE_DRIVER_APPLICATION", "EXPO_PUBLIC_MERCHANT_ENABLE_DRIVER_APPLICATION") !== undefined
        ? { enableDriverApplication: readViteEnvBool("VITE_MERCHANT_ENABLE_DRIVER_APPLICATION", "EXPO_PUBLIC_MERCHANT_ENABLE_DRIVER_APPLICATION") }
        : {}),
      ...(readViteEnvBool("VITE_MERCHANT_ENABLE_AI_ASSISTANT", "EXPO_PUBLIC_MERCHANT_ENABLE_AI_ASSISTANT") !== undefined
        ? { enableAiAssistant: readViteEnvBool("VITE_MERCHANT_ENABLE_AI_ASSISTANT", "EXPO_PUBLIC_MERCHANT_ENABLE_AI_ASSISTANT") }
        : {}),
    },
  };
}

export function getMerchantConfig(): MerchantBrandConfig {
  const base = readWebMerchantEnvConfig();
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

export function __setMerchantConfigOverrideForTests(
  override: PartialMerchantBrandConfig | null,
): void {
  runtimeOverride = override;
}

export function getMerchantBrandName(locale: "ar" | "en" = "ar"): string {
  const cfg = getMerchantConfig();
  return locale === "ar" ? cfg.nameAr : cfg.nameEn;
}

export function getMerchantTagline(locale: "ar" | "en" = "ar"): string {
  const cfg = getMerchantConfig();
  return locale === "ar" ? cfg.taglineAr : cfg.taglineEn;
}

export function getWhatsAppUrl(prefilledMessage?: string): string {
  const { whatsappPhone } = getMerchantConfig().contact;
  const digits = whatsappPhone.replace(/[^\d]/g, "");
  if (!prefilledMessage || prefilledMessage.trim().length === 0) {
    return `https://wa.me/${digits}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(prefilledMessage.trim())}`;
}

export function getSupportPhoneUrl(): string {
  const { supportPhone } = getMerchantConfig().contact;
  const cleaned = supportPhone.replace(/[^\d+]/g, "");
  return `tel:${cleaned}`;
}

export function getSupportEmailUrl(subject?: string): string {
  const { supportEmail } = getMerchantConfig().contact;
  if (!subject || subject.trim().length === 0) {
    return `mailto:${supportEmail}`;
  }
  return `mailto:${supportEmail}?subject=${encodeURIComponent(subject.trim())}`;
}

export function formatMerchantCurrency(amount: number, locale: "ar" | "en" = "ar"): string {
  const { currency } = getMerchantConfig();
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = safe.toFixed(2);
  return locale === "ar" ? `${formatted} ${currency.symbolAr}` : `${currency.symbolEn} ${formatted}`;
}
