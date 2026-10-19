jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: {},
    },
  },
}));

jest.mock("@/i18n", () => ({
  getStoredLanguage: () => "ar",
}));

import {
  resolveMerchantBrandConfig,
  applyMerchantBrandToTheme,
  defaultMerchantBrandConfig,
} from "@pharmacy/design-tokens";
import {
  getMerchantConfig,
  getMerchantBrandName,
  getMerchantTagline,
  getWhatsAppUrl,
  getSupportPhoneUrl,
  getSupportEmailUrl,
  __setMerchantConfigOverrideForTests,
} from "@/config/merchantConfig";
import { formatPrice } from "@/utils/format";

describe("White-Label Design System & Merchant Configuration", () => {
  afterEach(() => {
    __setMerchantConfigOverrideForTests(null);
  });

  describe("resolveMerchantBrandConfig", () => {
    it("returns safe defaults when called with null or undefined", () => {
      const resolved = resolveMerchantBrandConfig(null);
      expect(resolved).toEqual(defaultMerchantBrandConfig);
      expect(resolved.colors.primary).toBe("#0E7E74");
      expect(resolved.currency.code).toBe("EGP");
      expect(resolved.features.enablePrescriptions).toBe(true);
    });

    it("merges partial brand colors, contact, currency, and feature flags safely", () => {
      const custom = resolveMerchantBrandConfig({
        id: "al-shifa",
        brandName: { ar: "متجر الشفاء", en: "Al-Shifa Store" },
        colors: {
          primary: "#2563EB",
          primaryDark: "#1D4ED8",
        },
        contact: {
          whatsappNumber: "+966 50 123 4567",
          supportEmail: "help@alshifa.sa",
        },
        currency: {
          code: "SAR",
          symbolAr: "ر.س",
          symbolEn: "SAR",
          freeDeliveryThreshold: 150,
        },
        features: {
          enablePrescriptions: false,
          enableLoyalty: true,
        },
      });

      expect(custom.id).toBe("al-shifa");
      expect(custom.brandName.ar).toBe("متجر الشفاء");
      expect(custom.brandName.en).toBe("Al-Shifa Store");
      expect(custom.colors.primary).toBe("#2563EB");
      expect(custom.colors.primaryDark).toBe("#1D4ED8");
      expect(custom.colors.accent).toBe(defaultMerchantBrandConfig.colors.accent);
      expect(custom.contact.whatsappNumber).toBe("966501234567");
      expect(custom.contact.supportEmail).toBe("help@alshifa.sa");
      expect(custom.currency.symbolAr).toBe("ر.س");
      expect(custom.currency.freeDeliveryThreshold).toBe(150);
      expect(custom.features.enablePrescriptions).toBe(false);
      expect(custom.features.enableLoyalty).toBe(true);
    });
  });

  describe("applyMerchantBrandToTheme", () => {
    it("applies custom brand palette to light and dark themes", () => {
      const customLight = applyMerchantBrandToTheme("light", {
        primary: "#7C3AED",
        primaryDark: "#5B21B6",
        accent: "#EA580C",
      });

      expect(customLight.colors.brand.primary).toBe("#7C3AED");
      expect(customLight.colors.brand.primaryDark).toBe("#5B21B6");
      expect(customLight.colors.brand.accent).toBe("#EA580C");
      expect(customLight.colors.border.focus).toBe("#7C3AED");
      expect(customLight.gradients.brandPrimary).toEqual(["#7C3AED", "#5B21B6"]);

      const customDark = applyMerchantBrandToTheme("dark", {
        primary: "#7C3AED",
        primaryDark: "#5B21B6",
      });
      expect(customDark.name).toBe("dark");
      expect(customDark.colors.brand.primary).toBe("#7C3AED");
      expect(customDark.gradients.brandPrimary).toEqual(["#7C3AED", "#5B21B6"]);
    });
  });

  describe("merchantConfig runtime helpers & formatPrice", () => {
    it("provides localized brand name, contact URLs, and currency formatting", () => {
      __setMerchantConfigOverrideForTests({
        id: "noon-care",
        brandName: { ar: "نون كير", en: "Noon Care" },
        tagline: { ar: "عناية يومية متكاملة", en: "Complete Daily Care" },
        contact: {
          supportPhone: "+966550001111",
          supportPhoneDisplay: "+966 55 000 1111",
          whatsappNumber: "966550001111",
          supportEmail: "care@noon.com",
        },
        currency: {
          code: "SAR",
          symbolAr: "ر.س",
          symbolEn: "SAR",
          freeDeliveryThreshold: 200,
        },
      });

      expect(getMerchantConfig().id).toBe("noon-care");
      expect(getMerchantBrandName("ar")).toBe("نون كير");
      expect(getMerchantBrandName("en")).toBe("Noon Care");
      expect(getMerchantTagline("ar")).toBe("عناية يومية متكاملة");
      expect(getMerchantTagline("en")).toBe("Complete Daily Care");
      expect(getSupportPhoneUrl()).toBe("tel:+966550001111");
      expect(getSupportEmailUrl()).toBe("mailto:care@noon.com");
      expect(getWhatsAppUrl("Hello")).toBe("https://wa.me/966550001111?text=Hello");

      expect(formatPrice(125, "ar")).toContain("ر.س");
      expect(formatPrice(125, "en")).toContain("SAR");
    });
  });
});
