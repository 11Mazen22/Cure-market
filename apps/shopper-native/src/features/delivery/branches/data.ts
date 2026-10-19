/**
 * Branch seed data — authoritative source for all branches of the configured merchant.
 *
 * This file is the single source of truth for phones, hours, addresses,
 * names, and capability flags. Supabase is queried at runtime only
 * to patch coordinates or isActive status — everything else comes from here.
 *
 * When a new branch opens:
 *   1. Add an entry here with full capability flags.
 *   2. Deploy the app update.
 *   3. Optionally add the branch to Supabase so it appears in the
 *      real-time quote engine.
 */

import type { Branch } from "./types";
import { getMerchantBrandName } from "@/config/merchantConfig";

// ─── Map embed URL builder ────────────────────────────────────────────────────

/**
 * Builds a Google Maps embed URL from coordinates.
 * Uses the iframe-compatible `output=embed` format — no API key required.
 * The same formula used by shopper-web's buildMapEmbedUrl.
 */
export function buildBranchMapEmbedUrl(lat: number, lng: number, zoom = 18): string {
  return `https://maps.google.com/maps?q=${lat},${lng}&z=${zoom}&t=&ie=UTF8&iwloc=&output=embed`;
}

// ─── Shared constants ─────────────────────────────────────────────────────────

const OPENS  = "09:00";
const CLOSES = "23:00";

const HOURS_AR = "كل الأيام • من 9:00 صباحاً حتى 11:00 مساءً";
const HOURS_EN = "Every day • 9:00 AM – 11:00 PM";

const SHARED_HOURS = { ar: HOURS_AR, en: HOURS_EN, opens: OPENS, closes: CLOSES } as const;

// ─── Phone numbers ────────────────────────────────────────────────────────────

const GARDENIA_PHONE    = "01000000000";
const MAADI_PHONE       = "01000000000";
const DHABBAT_1_PHONE   = "01000000000";
const DHABBAT_2_PHONE   = "01000000000";
const ISMAILIA_14_PHONE = "01000000000";
const ISMAILIA_13_PHONE = "01000000000";
const WHATSAPP_LINE     = "201000000000";

// ─── Default capabilities ─────────────────────────────────────────────────────

const DEFAULT_CAPABILITIES = {
  deliveryEnabled:       true,
  pickupEnabled:         true,
  acceptsPrescriptions:  true,
  supportsRefrigeration: false,
  is24h:                 false,
  emergencyAvailable:    false,
} as const;

// ─── Helpers ──────────────────────────────────────────────────────────────────

const directionsUrl = (lat: number, lng: number): string =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;

// ─── Branch definitions ───────────────────────────────────────────────────────

export const BRANCHES: readonly Branch[] = [
  {
    ...DEFAULT_CAPABILITIES,
    id:              "gardenia",
    nameAr:          "جاردينيا سيتي",
    nameEn:          "Gardenia City",
    fullNameAr:      `${getMerchantBrandName("ar")} - جاردينيا سيتي`,
    fullNameEn:      `${getMerchantBrandName("en")} - Gardenia City`,
    addressAr:       "محل B1 مول CITY WALK كومباوند جاردينيا سيتي، القاهرة الجديدة",
    addressEn:       "Shop B1, City Walk Mall, Gardenia City Compound, New Cairo",
    phones:          [GARDENIA_PHONE, WHATSAPP_LINE],
    hours:           SHARED_HOURS,
    hoursAr:         HOURS_AR,
    hoursEn:         HOURS_EN,
    lat:             30.0683587,
    lng:             31.3880317,
    mapZoom:         18,
    isPrimary:       true,
    governorate:     "Cairo",
    area:            "القاهرة الجديدة",
    deliveryRadiusKm: 14,
    mapsDirectionsUrl: directionsUrl(30.0683587, 31.3880317),
  },
  {
    ...DEFAULT_CAPABILITIES,
    id:              "maadi",
    nameAr:          "المعادي",
    nameEn:          "Maadi",
    fullNameAr:      `${getMerchantBrandName("ar")} - المعادي`,
    fullNameEn:      `${getMerchantBrandName("en")} - Maadi`,
    addressAr:       "ش فلسطين، بندر مول، المعادي، القاهرة",
    addressEn:       "Palestine St., Bandar Mall, Maadi, Cairo",
    phones:          [MAADI_PHONE, WHATSAPP_LINE],
    hours:           SHARED_HOURS,
    hoursAr:         HOURS_AR,
    hoursEn:         HOURS_EN,
    lat:             29.9776648,
    lng:             31.2842375,
    mapZoom:         18,
    isPrimary:       false,
    governorate:     "Cairo",
    area:            "المعادي",
    mapsDirectionsUrl: directionsUrl(29.9776648, 31.2842375),
  },
  {
    ...DEFAULT_CAPABILITIES,
    id:              "masakin-dhabbat",
    nameAr:          "مساكن الضباط ١",
    nameEn:          "Masakin Al-Dabbat 1",
    fullNameAr:      `${getMerchantBrandName("ar")} - مساكن الضباط ١`,
    fullNameEn:      `${getMerchantBrandName("en")} - Masakin Al-Dabbat 1`,
    addressAr:       "عمارة 336 شارع فاطمة الزهراء متفرع من الميثاق، مساكن الضباط، مدينة نصر",
    addressEn:       "Building 336, Fatima Al-Zahraa St., off Al-Mithaq St., Masakin Al-Dabbat, Nasr City",
    phones:          [DHABBAT_1_PHONE, WHATSAPP_LINE],
    hours:           SHARED_HOURS,
    hoursAr:         HOURS_AR,
    hoursEn:         HOURS_EN,
    lat:             30.0482374,
    lng:             31.3909549,
    mapZoom:         18,
    isPrimary:       false,
    governorate:     "Cairo",
    area:            "مدينة نصر",
    mapsDirectionsUrl: directionsUrl(30.0482374, 31.3909549),
  },
  {
    ...DEFAULT_CAPABILITIES,
    id:              "masakin-dhabbat-2",
    nameAr:          "مساكن الضباط ٢",
    nameEn:          "Masakin Al-Dabbat 2",
    fullNameAr:      `${getMerchantBrandName("ar")} - مساكن الضباط ٢`,
    fullNameEn:      `${getMerchantBrandName("en")} - Masakin Al-Dabbat 2`,
    addressAr:       "عمارة 2004 شارع فاطمة الزهراء متفرع من الميثاق، الحي العاشر، مساكن الضباط، مدينة نصر",
    addressEn:       "Building 2004, Fatima Al-Zahraa St., off Al-Mithaq St., 10th District, Masakin Al-Dabbat, Nasr City",
    phones:          [DHABBAT_2_PHONE, WHATSAPP_LINE],
    hours:           SHARED_HOURS,
    hoursAr:         HOURS_AR,
    hoursEn:         HOURS_EN,
    lat:             30.0569117,
    lng:             31.4005032,
    mapZoom:         18,
    isPrimary:       false,
    governorate:     "Cairo",
    area:            "مدينة نصر",
    mapsDirectionsUrl: directionsUrl(30.0569117, 31.4005032),
  },
  {
    ...DEFAULT_CAPABILITIES,
    id:              "ismailia-14",
    nameAr:          "شارع الاسماعيليه - ١٤",
    nameEn:          "Ismailia St. – No. 14",
    fullNameAr:      `${getMerchantBrandName("ar")} - شارع الاسماعيليه ١٤`,
    fullNameEn:      `${getMerchantBrandName("en")} - Ismailia St. No. 14`,
    addressAr:       "١٤ ش الإسماعيلية متفرع من شارع الميثاق، زهراء مدينة نصر",
    addressEn:       "14 Ismailia St., off Al-Mithaq St., Zahraa Nasr City",
    phones:          [ISMAILIA_14_PHONE, WHATSAPP_LINE],
    hours:           SHARED_HOURS,
    hoursAr:         HOURS_AR,
    hoursEn:         HOURS_EN,
    lat:             30.0495768,
    lng:             31.3882602,
    mapZoom:         18,
    isPrimary:       false,
    governorate:     "Cairo",
    area:            "مدينة نصر",
    mapsDirectionsUrl: directionsUrl(30.0495768, 31.3882602),
  },
  {
    ...DEFAULT_CAPABILITIES,
    id:              "ismailia-13",
    nameAr:          "شارع الاسماعيليه - ١٣",
    nameEn:          "Ismailia St. – No. 13",
    fullNameAr:      `${getMerchantBrandName("ar")} - شارع الاسماعيليه ١٣`,
    fullNameEn:      `${getMerchantBrandName("en")} - Ismailia St. No. 13`,
    addressAr:       "١٣ ش الأسماعيلية متفرع من شارع الميثاق، زهراء مدينة نصر",
    addressEn:       "13 Ismailia St., off Al-Mithaq St., Zahraa Nasr City",
    phones:          [ISMAILIA_13_PHONE, WHATSAPP_LINE],
    hours:           SHARED_HOURS,
    hoursAr:         HOURS_AR,
    hoursEn:         HOURS_EN,
    lat:             30.0501768,
    lng:             31.3888602,
    mapZoom:         18,
    isPrimary:       false,
    governorate:     "Cairo",
    area:            "مدينة نصر",
    mapsDirectionsUrl: directionsUrl(30.0501768, 31.3888602),
  },
];

export const DELIVERY_BRANCHES = BRANCHES.filter((b) => b.deliveryEnabled);

export function findBranchById(id: string | null | undefined): Branch | null {
  if (!id) return null;
  return BRANCHES.find((b) => b.id === id) ?? null;
}

export function getPrimaryBranch(): Branch {
  return BRANCHES.find((b) => b.isPrimary) ?? BRANCHES[0];
}
