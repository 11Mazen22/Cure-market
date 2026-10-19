/**
 * White-Label Merchant Brand & Store Configuration Tokens
 *
 * Defines the central schema, validation, color derivation helpers, and safe
 * fallback defaults for theming and branding any merchant deployment without
 * rewriting screens.
 *
 * Security & Multi-Tenancy Note:
 * This configuration layer governs public visual identity, store contact
 * links, locale/currency presentation, and non-sensitive UI feature toggles.
 * It NEVER stores service-role keys or private backend secrets, and it does
 * not replace backend tenant authorization or RLS isolation.
 */

import { darkTheme, lightTheme, type SemanticTheme, type ThemeName } from "./semantic";

export interface MerchantBrandColors {
  /** Primary brand accent hex (e.g. "#0E7E74") */
  primary: string;
  /** Light tint surface hex derived or specified for primary (e.g. "#E8F6F4") */
  primaryLight: string;
  /** Pressed / darker brand accent hex (e.g. "#085B54") */
  primaryDark: string;
  /** Secondary / promotional accent hex (e.g. "#D97706") */
  accent: string;
  /** Light tint surface hex for secondary accent (e.g. "#FEF3C7") */
  accentLight: string;
}

export interface MerchantContactConfig {
  /** Public customer support phone number (tel format, e.g. "+201112343212") */
  supportPhone: string;
  /** Formatted customer support phone for display (e.g. "+20 111 234 3212") */
  supportPhoneDisplay: string;
  /** WhatsApp phone number in international digits without '+' (e.g. "201112343212") */
  whatsappPhone: string;
  /** Alias for whatsappPhone */
  whatsappNumber: string;
  /** Public support email address */
  supportEmail: string;
  /** Optional merchant website URL */
  websiteUrl?: string;
}

export interface MerchantCurrencyConfig {
  /** ISO 4217 currency code (e.g. "EGP", "SAR", "AED", "USD") */
  code: string;
  /** Localized currency label in Arabic (e.g. "ج.م", "ر.س") */
  symbolAr: string;
  /** Localized currency label in English (e.g. "EGP", "SAR") */
  symbolEn: string;
  /** Free delivery threshold in store currency (0 to disable banner) */
  freeDeliveryThreshold: number;
}

export interface MerchantFeatureFlags {
  /** Whether prescription upload, scan, transfer, and refill flows are shown */
  enablePrescriptions: boolean;
  /** Whether manual transfer payment methods (e.g. Vodafone Cash, InstaPay) are offered */
  enableManualPayments: boolean;
  /** Whether promo code input is enabled in Checkout */
  enablePromoCodes: boolean;
  /** Whether loyalty / rewards points UI is enabled */
  enableLoyalty: boolean;
  /** Whether the courier/driver application link is shown in Profile */
  enableDriverApplication: boolean;
  /**
   * Whether the AI assistant surfaces (shopper float + admin AI operations)
   * are shown. The assistant itself always runs server-side through the
   * ai-gateway Edge Function — this flag only controls the UI entry points.
   */
  enableAiAssistant: boolean;
}

export interface MerchantBrandConfig {
  /** Non-secret merchant slug / identifier */
  merchantId: string;
  /** Alias for merchantId */
  id: string;
  /** Arabic display name */
  nameAr: string;
  /** English display name */
  nameEn: string;
  /** Structured localized brandName */
  brandName: { ar: string; en: string };
  /** Short Arabic tagline */
  taglineAr: string;
  /** Short English tagline */
  taglineEn: string;
  /** Structured localized tagline */
  tagline: { ar: string; en: string };
  /** Optional remote or bundled logo URI */
  logoUrl?: string;
  /** Brand color overrides */
  colors: MerchantBrandColors;
  /** Store support contact channels */
  contact: MerchantContactConfig;
  /** Store currency & delivery threshold settings */
  currency: MerchantCurrencyConfig;
  /** Supported UI capability flags */
  features: MerchantFeatureFlags;
}

const HEX_COLOR_RE = /^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR_RE.test(value.trim());
}

/**
 * Default white-label configuration.
 * Uses a clean, neutral health & wellness commerce identity with safe defaults
 * so unconfigured or partially configured environments never crash or leak
 * broken placeholders.
 */
export const defaultMerchantBrandConfig: MerchantBrandConfig = {
  merchantId: "cure-market",
  id: "cure-market",
  nameAr: "كيور ماركت",
  nameEn: "Cure Market",
  brandName: {
    ar: "كيور ماركت",
    en: "Cure Market",
  },
  taglineAr: "رعاية صحية ومنتجات يومية موثوقة لباب بيتك",
  taglineEn: "Trusted healthcare, wellness & daily essentials delivered",
  tagline: {
    ar: "رعاية صحية ومنتجات يومية موثوقة لباب بيتك",
    en: "Trusted healthcare, wellness & daily essentials delivered",
  },
  logoUrl: undefined,
  colors: {
    primary: "#0E7E74",
    primaryLight: "#E8F6F4",
    primaryDark: "#085B54",
    accent: "#D97706",
    accentLight: "#FEF3C7",
  },
  contact: {
    supportPhone: "+201000000000",
    supportPhoneDisplay: "+20 100 000 0000",
    whatsappPhone: "201000000000",
    whatsappNumber: "201000000000",
    supportEmail: "lumensprache@gmail.com",
    websiteUrl: undefined,
  },
  currency: {
    code: "EGP",
    symbolAr: "ج.م",
    symbolEn: "EGP",
    freeDeliveryThreshold: 300,
  },
  features: {
    enablePrescriptions: true,
    enableManualPayments: true,
    enablePromoCodes: true,
    enableLoyalty: true,
    enableDriverApplication: true,
    enableAiAssistant: true,
  },
};

export type PartialMerchantBrandConfig = {
  merchantId?: string;
  id?: string;
  nameAr?: string;
  nameEn?: string;
  brandName?: { ar?: string; en?: string };
  taglineAr?: string;
  taglineEn?: string;
  tagline?: { ar?: string; en?: string };
  logoUrl?: string;
  colors?: Partial<MerchantBrandColors>;
  contact?: Partial<MerchantContactConfig>;
  currency?: Partial<MerchantCurrencyConfig>;
  features?: Partial<MerchantFeatureFlags>;
};

function cleanNonEmptyString(val: unknown, fallback: string): string {
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : fallback;
}

function cleanHex(val: unknown, fallback: string): string {
  return isValidHexColor(val) ? val.trim() : fallback;
}

/**
 * Merges a partial merchant config with `defaultMerchantBrandConfig`,
 * validating hex colors, numbers, and strings so malformed config inputs
 * safely fall back to canonical defaults.
 */
export function resolveMerchantBrandConfig(
  override?: PartialMerchantBrandConfig | null,
): MerchantBrandConfig {
  if (!override) return defaultMerchantBrandConfig;
  const d = defaultMerchantBrandConfig;

  const freeThreshold =
    typeof override.currency?.freeDeliveryThreshold === "number" &&
    Number.isFinite(override.currency.freeDeliveryThreshold) &&
    override.currency.freeDeliveryThreshold >= 0
      ? override.currency.freeDeliveryThreshold
      : d.currency.freeDeliveryThreshold;

  const resolvedId = cleanNonEmptyString(override.id ?? override.merchantId, d.merchantId);
  const resolvedNameAr = cleanNonEmptyString(override.brandName?.ar ?? override.nameAr, d.nameAr);
  const resolvedNameEn = cleanNonEmptyString(override.brandName?.en ?? override.nameEn, d.nameEn);
  const resolvedTaglineAr = cleanNonEmptyString(override.tagline?.ar ?? override.taglineAr, d.taglineAr);
  const resolvedTaglineEn = cleanNonEmptyString(override.tagline?.en ?? override.taglineEn, d.taglineEn);
  const rawWhatsapp = cleanNonEmptyString(
    override.contact?.whatsappNumber ?? override.contact?.whatsappPhone,
    d.contact.whatsappPhone,
  ).replace(/[^\d]/g, "");
  const resolvedSupportPhone = cleanNonEmptyString(override.contact?.supportPhone, d.contact.supportPhone);
  const resolvedSupportPhoneDisplay = cleanNonEmptyString(
    override.contact?.supportPhoneDisplay ?? override.contact?.supportPhone,
    d.contact.supportPhoneDisplay,
  );

  return {
    merchantId: resolvedId,
    id: resolvedId,
    nameAr: resolvedNameAr,
    nameEn: resolvedNameEn,
    brandName: { ar: resolvedNameAr, en: resolvedNameEn },
    taglineAr: resolvedTaglineAr,
    taglineEn: resolvedTaglineEn,
    tagline: { ar: resolvedTaglineAr, en: resolvedTaglineEn },
    logoUrl:
      typeof override.logoUrl === "string" && override.logoUrl.trim().length > 0
        ? override.logoUrl.trim()
        : d.logoUrl,
    colors: {
      primary: cleanHex(override.colors?.primary, d.colors.primary),
      primaryLight: cleanHex(override.colors?.primaryLight, d.colors.primaryLight),
      primaryDark: cleanHex(override.colors?.primaryDark, d.colors.primaryDark),
      accent: cleanHex(override.colors?.accent, d.colors.accent),
      accentLight: cleanHex(override.colors?.accentLight, d.colors.accentLight),
    },
    contact: {
      supportPhone: resolvedSupportPhone,
      supportPhoneDisplay: resolvedSupportPhoneDisplay,
      whatsappPhone: rawWhatsapp,
      whatsappNumber: rawWhatsapp,
      supportEmail: cleanNonEmptyString(override.contact?.supportEmail, d.contact.supportEmail),
      websiteUrl: cleanNonEmptyString(
        override.contact?.websiteUrl,
        d.contact.websiteUrl ?? "",
      ) || undefined,
    },
    currency: {
      code: cleanNonEmptyString(override.currency?.code, d.currency.code),
      symbolAr: cleanNonEmptyString(override.currency?.symbolAr, d.currency.symbolAr),
      symbolEn: cleanNonEmptyString(override.currency?.symbolEn, d.currency.symbolEn),
      freeDeliveryThreshold: freeThreshold,
    },
    features: {
      enablePrescriptions:
        typeof override.features?.enablePrescriptions === "boolean"
          ? override.features.enablePrescriptions
          : d.features.enablePrescriptions,
      enableManualPayments:
        typeof override.features?.enableManualPayments === "boolean"
          ? override.features.enableManualPayments
          : d.features.enableManualPayments,
      enablePromoCodes:
        typeof override.features?.enablePromoCodes === "boolean"
          ? override.features.enablePromoCodes
          : d.features.enablePromoCodes,
      enableLoyalty:
        typeof override.features?.enableLoyalty === "boolean"
          ? override.features.enableLoyalty
          : d.features.enableLoyalty,
      enableDriverApplication:
        typeof override.features?.enableDriverApplication === "boolean"
          ? override.features.enableDriverApplication
          : d.features.enableDriverApplication,
      enableAiAssistant:
        typeof override.features?.enableAiAssistant === "boolean"
          ? override.features.enableAiAssistant
          : d.features.enableAiAssistant,
    },
  };
}

/**
 * Applies a merchant's brand color overrides onto the canonical light or dark
 * `SemanticTheme`, keeping all surface contrast, typography, spacing, and
 * elevation tokens intact.
 */
export function applyMerchantBrandToTheme(
  mode: ThemeName,
  brandColors?: Partial<MerchantBrandColors> | null,
): SemanticTheme {
  const base = mode === "dark" ? darkTheme : lightTheme;
  if (!brandColors) return base;

  const resolved = resolveMerchantBrandConfig({ colors: brandColors }).colors;
  const isCustomPrimary =
    resolved.primary.toLowerCase() !== defaultMerchantBrandConfig.colors.primary.toLowerCase();

  if (!isCustomPrimary && !brandColors.accent) {
    return base;
  }

  return {
    ...base,
    colors: {
      ...base.colors,
      brand: {
        ...base.colors.brand,
        primary: resolved.primary,
        primaryLight: mode === "dark" ? base.colors.brand.primaryLight : resolved.primaryLight,
        primaryDark: resolved.primaryDark,
        secondary: resolved.primary,
        accent: resolved.accent,
        accentLight: mode === "dark" ? base.colors.brand.accentLight : resolved.accentLight,
      },
      border: {
        ...base.colors.border,
        focus: resolved.primary,
      },
    },
    gradients: {
      ...base.gradients,
      brandPrimary: [resolved.primary, resolved.primaryDark],
      heroPrimary: [resolved.primaryDark, resolved.primary, resolved.primary],
    },
  };
}
