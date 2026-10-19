import ar from "@/i18n/locales/ar.json";
import en from "@/i18n/locales/en.json";
import { mapOrderStatus } from "../statusMap";

const translateFrom = (locale: Record<string, unknown>) =>
  ((key: string, options?: { defaultValue?: string }) => {
    const value = key.split(".").reduce<unknown>((node, part) =>
      node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined,
    locale);
    return typeof value === "string" ? value : options?.defaultValue ?? key;
  }) as Parameters<typeof mapOrderStatus>[1];

describe("order status localization", () => {
  it.each(["pending", "preparing", "ready", "driver_assigned", "driver_accepted", "out_for_delivery", "delivered", "cancelled"])(
    "%s resolves localized Arabic and English text",
    (status) => {
      const arabic = mapOrderStatus(status, translateFrom(ar)).label;
      const english = mapOrderStatus(status, translateFrom(en)).label;
      expect(arabic).not.toBe(english);
      expect(/[\u0600-\u06ff]/.test(arabic)).toBe(true);
    },
  );
});
