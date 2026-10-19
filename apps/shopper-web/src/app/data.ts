import brandLogo from "@assets/brand/logo.png";
import brandMark from "@assets/brand/mark.png";
import heroIcon from "@assets/brand/hero-icon.png";
import heroLogo from "@assets/brand/hero-logo.png";
import pharmacyInterior from "../assets/pharmacy-interior.jpg";
import pharmacyInteriorBrand from "../assets/pharmacy-interior-brand.jpg";
import pharmacyInteriorCounter from "../assets/pharmacy-interior-counter.jpg";
import pharmacyInteriorShelves from "../assets/pharmacy-interior-shelves.jpg";
import pharmacyHomeWide from "../assets/pharmacy-home-wide.jpg";
import pharmacyHomePortrait from "../assets/pharmacy-home-portrait.jpg";
import { getServiceHoursSentence } from "./config";
import { getMerchantBrandName } from "../config/merchantConfig";

/**
 * Generate a Google Maps embed URL from coordinates.
 * Uses the maps.google.com embed format which works without an API key
 * and always shows the exact pin at the given lat/lng.
 */
function buildMapEmbedUrl(lat: number, lng: number, zoom = 17): string {
  return `https://maps.google.com/maps?q=${lat},${lng}&z=${zoom}&t=&ie=UTF8&iwloc=&output=embed`;
}

export const images = {
  pic0: pharmacyInteriorBrand,
  pic1: pharmacyInterior,
  pic2: pharmacyInteriorCounter,
  pic3: pharmacyInteriorShelves,
  homeWide: pharmacyHomeWide,
  homePortrait: pharmacyHomePortrait,
  logo: brandLogo,
  logoMark: brandMark,
  logoHero: heroIcon,
  heroLogo,
  videoLink: "https://www.canva.com/design/DAHFcw0san0/rFsIDX1QRsFF_QYZua20hA/watch?embed",
};

/** Additional promo clips (same or alternate embeds). */
export const promoVideoGallery = [
  {
    id: "main",
    titleAr: "تعريف بالمنصة",
    titleEn: "Platform overview",
    src: "https://www.canva.com/design/DAHFcw0san0/rFsIDX1QRsFF_QYZua20hA/watch?embed",
  },
  {
    id: "walkthrough",
    titleAr: "جولة إضافية في الخدمة",
    titleEn: "Additional service walkthrough",
    src: "https://www.canva.com/design/DAHFcw0san0/rFsIDX1QRsFF_QYZua20hA/watch?embed",
  },
] as const;

export const siteContact = {
  phoneDisplay: "+20 100 000 0000",
  phoneHref: "+201000000000",
  whatsappDisplay: "+20 10 00000000",
  whatsappHref: "201000000000",
  email: "lumensprache@gmail.com",
  whatsappUrl: "https://wa.me/201000000000",
  mainBranchAr: "الفرع الرئيسي — كيور ماركت",
  mainBranchEn: "Main branch — Cure Market",
} as const;

export const siteSocials = [
  { id: "facebook", label: "Facebook", href: "https://www.facebook.com/example-merchant" },
  { id: "instagram", label: "Instagram", href: "https://www.instagram.com/example-merchant" },
  { id: "tiktok", label: "TikTok", href: "https://www.tiktok.com/@example-merchant" },
  { id: "youtube", label: "YouTube", href: "https://www.youtube.com/@example-merchant" },
] as const;

const sharedBranchHoursAr = getServiceHoursSentence("ar");
const sharedBranchHoursEn = getServiceHoursSentence("en");

// Branch phone numbers — placeholders only (each merchant deployment sets real values)
const gardeniaPhone   = "+201000000000";
const maadiPhone      = "+201000000000";
const dhabbatPhone1   = "+201000000000";
const dhabbatPhone2   = "+201000000000";
const ismailia14Phone = "+201000000000";
const ismailia13Phone = "+201000000000";
const whatsappLine    = "+201000000000";

const buildBranchDirectionsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;

export type SiteLocation = {
  id: string;
  nameAr: string;
  nameEn: string;
  fullNameAr: string;
  fullNameEn: string;
  addressAr: string;
  addressEn: string;
  phones: string[];
  hoursAr: string;
  hoursEn: string;
  mapsDirectionsUrl: string;
  mapQuery: string;
  lat: number;
  lng: number;
  mapZoom: number;
  isPrimary: boolean;
  governorate: "Cairo";
  area: string;
  deliveryEnabled: boolean;
  mapEmbedSrc?: string;
};

export const locations = [
  {
    id: "gardenia",
    nameAr: "جاردينيا سيتي",
    nameEn: "Gardenia City",
    fullNameAr: `${getMerchantBrandName("ar")} - جاردينيا سيتي`,
    fullNameEn: `${getMerchantBrandName("en")} - Gardenia City`,
    addressAr: "محل B1 مول CITY WALK كومباوند جاردينيا سيتي",
    addressEn: "Shop B1, City Walk Mall, Gardenia City Compound",
    phones: [gardeniaPhone, whatsappLine],
    hoursAr: sharedBranchHoursAr,
    hoursEn: sharedBranchHoursEn,
    mapsDirectionsUrl: buildBranchDirectionsUrl(30.0683587, 31.3880317),
    mapQuery: "30.0683587,31.3880317",
    lat: 30.0683587,
    lng: 31.3880317,
    mapZoom: 18,
    isPrimary: true,
    governorate: "Cairo",
    area: "القاهرة الجديدة",
    deliveryEnabled: true,
    mapEmbedSrc: buildMapEmbedUrl(30.0683587, 31.3880317, 18),
  },
  {
    id: "maadi",
    nameAr: "المعادي",
    nameEn: "Maadi",
    fullNameAr: `${getMerchantBrandName("ar")} - المعادي`,
    fullNameEn: `${getMerchantBrandName("en")} - Maadi`,
    addressAr: "ش فلسطين، بندر مول، المعادي، القاهرة",
    addressEn: "Palestine St., Bandar Mall, Maadi, Cairo",
    phones: [maadiPhone, whatsappLine],
    hoursAr: sharedBranchHoursAr,
    hoursEn: sharedBranchHoursEn,
    mapsDirectionsUrl: buildBranchDirectionsUrl(29.9776648, 31.2842375),
    mapQuery: "29.9776648,31.2842375",
    lat: 29.9776648,
    lng: 31.2842375,
    mapZoom: 18,
    isPrimary: false,
    governorate: "Cairo",
    area: "المعادي",
    deliveryEnabled: true,
    mapEmbedSrc: buildMapEmbedUrl(29.9776648, 31.2842375, 18),
  },
  {
    id: "masakin-dhabbat",
    nameAr: "مساكن الضباط",
    nameEn: "Masakin Al-Dabbat",
    fullNameAr: `${getMerchantBrandName("ar")} - مساكن الضباط`,
    fullNameEn: `${getMerchantBrandName("en")} - Masakin Al-Dabbat`,
    addressAr: "عمارة 336 شارع فاطمة الزهراء متفرع من الميثاق، مساكن الضباط، مدينة نصر",
    addressEn: "Building 336, Fatima Al-Zahraa St., off Al-Mithaq St., Masakin Al-Dabbat, Nasr City",
    phones: [dhabbatPhone1, whatsappLine],
    hoursAr: sharedBranchHoursAr,
    hoursEn: sharedBranchHoursEn,
    mapsDirectionsUrl: buildBranchDirectionsUrl(30.0482374, 31.3909549),
    mapQuery: "30.0482374,31.3909549",
    lat: 30.0482374,
    lng: 31.3909549,
    mapZoom: 18,
    isPrimary: false,
    governorate: "Cairo",
    area: "مدينة نصر",
    deliveryEnabled: true,
    mapEmbedSrc: buildMapEmbedUrl(30.0482374, 31.3909549, 18),
  },
  {
    id: "masakin-dhabbat-2",
    nameAr: "مساكن الضباط ٢",
    nameEn: "Masakin Al-Dabbat 2",
    fullNameAr: `${getMerchantBrandName("ar")} - مساكن الضباط ٢`,
    fullNameEn: `${getMerchantBrandName("en")} - Masakin Al-Dabbat 2`,
    addressAr: "عمارة 2004 شارع فاطمة الزهراء متفرع من الميثاق، الحي العاشر، مساكن الضباط، مدينة نصر",
    addressEn: "Building 2004, Fatima Al-Zahraa St., off Al-Mithaq St., 10th District, Masakin Al-Dabbat, Nasr City",
    phones: [dhabbatPhone2, whatsappLine],
    hoursAr: sharedBranchHoursAr,
    hoursEn: sharedBranchHoursEn,
    mapsDirectionsUrl: buildBranchDirectionsUrl(30.0569117, 31.4005032),
    mapQuery: "30.0569117,31.4005032",
    lat: 30.0569117,
    lng: 31.4005032,
    mapZoom: 18,
    isPrimary: false,
    governorate: "Cairo",
    area: "مدينة نصر",
    deliveryEnabled: true,
    mapEmbedSrc: buildMapEmbedUrl(30.0569117, 31.4005032, 18),
  },
  {
    id: "ismailia-14",
    nameAr: "شارع الاسماعيليه - ١٤",
    nameEn: "Ismailia St. – No. 14",
    fullNameAr: `${getMerchantBrandName("ar")} - شارع الاسماعيليه ١٤`,
    fullNameEn: `${getMerchantBrandName("en")} - Ismailia St. No. 14`,
    addressAr:       "١٤ ش الإسماعيلية متفرع من شارع الميثاق، زهراء مدينة نصر",
    addressEn:       "14 Ismailia St., off Al-Mithaq St., Zahraa Nasr City",
    phones: [ismailia14Phone, whatsappLine],
    hoursAr: sharedBranchHoursAr,
    hoursEn: sharedBranchHoursEn,
    mapsDirectionsUrl: buildBranchDirectionsUrl(30.0495768, 31.3882602),
    mapQuery: "30.0495768,31.3882602",
    lat: 30.0495768,
    lng: 31.3882602,
    mapZoom: 18,
    isPrimary: false,
    governorate: "Cairo",
    area: "مدينة نصر",
    deliveryEnabled: true,
    mapEmbedSrc: buildMapEmbedUrl(30.0495768, 31.3882602, 18),
  },
  {
    id: "ismailia-13",
    nameAr: "شارع الاسماعيليه - ١٣",
    nameEn: "Ismailia St. – No. 13",
    fullNameAr: `${getMerchantBrandName("ar")} - شارع الاسماعيليه ١٣`,
    fullNameEn: `${getMerchantBrandName("en")} - Ismailia St. No. 13`,
    addressAr: "١٣ ش الأسماعيلية متفرع من شارع الميثاق، زهراء مدينة نصر",
    addressEn: "13 Ismailia St., off Al-Mithaq St., Zahraa Nasr City",
    phones: [ismailia13Phone, whatsappLine],
    hoursAr: sharedBranchHoursAr,
    hoursEn: sharedBranchHoursEn,
    mapsDirectionsUrl: buildBranchDirectionsUrl(30.0501768, 31.3888602),
    mapQuery: "30.0501768,31.3888602",
    lat: 30.0501768,
    lng: 31.3888602,
    mapZoom: 18,
    isPrimary: false,
    governorate: "Cairo",
    area: "مدينة نصر",
    deliveryEnabled: true,
    mapEmbedSrc: buildMapEmbedUrl(30.0501768, 31.3888602, 18),
  },
] satisfies readonly SiteLocation[];

export const deliveryLocations = locations.filter((location) => location.deliveryEnabled);
