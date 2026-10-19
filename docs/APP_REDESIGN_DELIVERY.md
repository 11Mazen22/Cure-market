# ANTIGRAVITY ARGON — Shopper Mobile Application Redesign & White-Label Architecture Delivery

**Target Application**: `apps/shopper-native` (`@pharmacy/shopper-native`)  
**Shared Native Packages**: `packages/design-tokens` (`@pharmacy/design-tokens`), `packages/ui-native` (`@pharmacy/ui-native`)  
**Isolated Workspace**: `I:\White-template-App-Redesign-Isolated`  
**Primary Repository (Untouched)**: `I:\White-template`  

---

## 1. Executive Summary

This delivery transforms `apps/shopper-native` from a merchant-hardcoded pharmacy application ("United Pharmacy" / "صيدليات المتحدة") with mixed legacy V1, V2, and V4 visual surfaces into a cohesive, modern, white-label commerce mobile application built on the **Clinical Calm V4 Editorial** design language.

### Key Achievements
1. **End-to-End White-Label Architecture**:
   - Created a central, type-safe White-Label configuration contract (`MerchantBrandConfig`) in `packages/design-tokens/src/whiteLabel.ts` and a runtime configuration reader (`merchantConfig.ts`) in `apps/shopper-native/src/config/merchantConfig.ts`.
   - Wired `ThemeProvider` (`packages/ui-native/src/theme.tsx`) to dynamically adapt light and dark `NativeTheme` palettes, focus borders, and brand gradients (`theme.gradients.brandPrimary`) from the active merchant's brand colors.
   - Eliminated hardcoded merchant names (`"United Pharmacy"`, `"صيدليات المتحدة"`), phone numbers (`[redacted-phone]`), WhatsApp URLs (`https://wa.me/201112343212`), support emails (`[redacted-support-email]`), and currency symbols (`ج.م` / `EGP`) across customer-facing screens, replacing them with configurable merchant metadata and feature flags (`enablePrescriptions`, `enableManualPayments`, `enablePromoCodes`, `enableDriverApplication`, `enableLoyalty`).
2. **Cohesive "Clinical Calm" Editorial UI Across the Customer Journey**:
   - Replaced heavy legacy dark/teal gradient hero headers and decorative background orbs on **Home**, **Category Detail**, **Deals**, **Checkout**, **Orders**, and **Profile** with clean, theme-reactive editorial surface headers (`canvas.surface`), crisp `1px` hairlines (`border.default`), sunken surface wells (`canvas.surfaceMuted`), and adaptive `StatusBar` styling.
   - Unified primary call-to-action buttons (`Button` primitive, Product Detail dock, Cart checkout bar, Checkout step CTAs) to use solid brand-primary fills with clear disabled state feedback (`opacity: 0.52`).
   - Upgraded **ProductCard**, **Hero**, **DeliveryHeader**, **HomeSkeleton**, **TodayCare**, **FlashSaleSection**, **Search**, **Product Detail**, **Cart**, **Checkout**, **Orders**, **Track Order**, **Profile**, **Authentication**, **Account Management**, **Prescriptions**, and **Info/Legal** screens.
3. **Strict Preservation of Real Business Logic & Fail-Closed Security**:
   - Preserved 100% of existing Supabase RPCs (`create_order_Validating_stock`, `reserve_order_stock`, `release_order_stock`), TanStack Query hooks, Zustand stores (`cartStore`, `orderStore`, `wishlistStore`, `addressStore`, `prescriptionsStore`), auth flows, and fail-closed startup behavior (`ConfigurationRequiredScreen`).

---

## 2. Isolated Workspace Verification

- **Source Repository**: `I:\White-template`
- **Isolated Workspace**: `I:\White-template-App-Redesign-Isolated`
- **Exclusions Enforced During Copy & Verification**:
  - `.git` (no Git metadata copied; zero Git branch/commit/push/merge/fetch/pull operations executed)
  - `.env`, `.env.*` (zero secret or environment files copied)
  - `.mcp.json`, `.supabase`, `.vercel`, `.claude`, `.cursor`, `.agent`
  - `*.pem`, `*.key`, `*.jks`, `*.keystore`, `*.p12`, `*.pfx`
  - `node_modules`, `.turbo`, `.expo`, `dist`, `build`, `coverage`, `android`, `ios`
- **Primary Repository Integrity**:
  - `I:\White-template` was accessed strictly read-only for initial inspection and remains 100% unmodified.

---

## 3. Existing Product & Plan Alignment

Prior to implementation, the following architecture and product documents were audited and respected:
- `PROJECT_HANDBOOK.md` & `ENGINEERING_ROADMAP.md` (monorepo boundaries, strict fail-closed Supabase initialization, no service-role keys in client bundles).
- `apps/shopper-native/ARCHITECTURE.md` (Expo Router route groups, feature slices, Zustand + MMKV state, TanStack Query, i18n Arabic-first RTL layout rules).
- `PRODUCT_BLUEPRINT.md` & `MISSIONS.ar.md` (Clinical Calm V4 design direction: warm alabaster `#F8FAFC` light canvas, crisp white `#FFFFFF` cards, sunken `#F1F5F9` wells, `1px` borders, solid brand-primary CTAs, Cairo + Plus Jakarta Sans typography, Hermes-safe formatting without `Intl` locale crashes).

### Documented Design & Architecture Decisions
1. **Editorial Surface Headers over Heavy Gradient Heroes**:
   - Earlier iterations mixed oversized dark navy/teal gradient banners (`#062E2B`, `#0B1426`) with decorative translucent circles on Home, Profile, Orders, and Checkout. We unified these screens around the Clinical Calm V4 editorial surface treatment (`canvas.surface` with `border.default` hairline, tinted brand icon well, and adaptive `StatusBar`), which works seamlessly in both Light and Dark mode and adapts cleanly to any merchant's primary color.
2. **Feature-Gated Pharmacy & Local Payment Capabilities**:
   - Rather than deleting working prescription or Egyptian manual wallet (InstaPay / Vodafone Cash) flows, we gated their entry points on `merchantConfig.features` (`enablePrescriptions`, `enableManualPayments`, `enablePromoCodes`, `enableDriverApplication`). Merchants operating as general retail stores can disable prescriptions via configuration while pharmacies retain the full prescription workflow.
3. **Navigation Integrity**:
   - Removed 3 unregistered phantom tab declarations (`map`, `meds`, `search`) from `app/(customer)/(tabs)/_layout.tsx`.
   - Fixed a broken navigation link in `TodayCare.tsx` that pointed to `/(customer)/(tabs)/meds` (non-existent route) so it now routes to `/(customer)/prescriptions`.
   - Removed the fake/unwired `"FaceID enabled for this device"` prompt in `app/(auth)/login.tsx`.
   - Made the Terms of Service and Privacy Policy notice in `app/(auth)/register.tsx` interactive links to `/(customer)/(info)/terms` and `/(customer)/(info)/privacy`.

---

## 4. Screen-by-Screen Redesign Report

### A. App Entry, Configuration & Navigation
- **`app/_layout.tsx`**:
  - Wired `useMerchantConfig()` into `<ThemeProvider brandColors={merchantConfig.colors}>`.
  - Replaced hardcoded `<StatusBar style="dark" />` with `<AdaptiveStatusBar />` that reacts to `useTheme().isDark`.
- **`src/shared/components/ConfigurationRequiredScreen.tsx`**:
  - Redesigned the fail-closed missing-configuration screen with a Clinical Calm editorial layout, diagnostic badge, step-by-step developer recovery checklist, and dynamic brand title (`EXPO_PUBLIC_MERCHANT_NAME_EN` fallback) while maintaining zero external hook dependencies.
- **`app/onboarding.tsx`**:
  - Replaced hardcoded brand references and static colors with `useMerchantConfig().brandName` and `theme.colors.brand.primary` / `primaryLight`.
- **`app/(customer)/(tabs)/_layout.tsx`**:
  - Cleaned up tab declarations to the 5 real tabs (`index`, `products`, `wishlist`, `cart`, `profile`) and removed phantom `map`, `meds`, and `search` declarations.
- **`src/shared/components/AppLogo.tsx` & `src/shared/components/AppHeader.tsx`**:
  - `AppLogo` now renders a remote merchant `logoUrl` when configured and falls back gracefully to the local asset or a themed storefront icon if missing or if image loading fails.
  - `AppHeader` uses subtle circular icon wells (`canvas.surfaceMuted`), brand-primary cart badges, and Arabic-safe `letterSpacing`.

### B. Home & Discovery
- **`src/features/home/components/DeliveryHeader.tsx`**:
  - Redesigned as an integrated editorial top bar with safe-area top inset padding, merchant logo + `brandName` eyebrow, interactive delivery zone selector pill, and notification bell with unread badge.
- **`src/features/home/components/Hero.tsx`**:
  - Replaced the oversized dark gradient hero with a clean editorial surface (`canvas.surface`), command-style search bar (`canvas.surfaceMuted`) with voice/camera/Rx shortcuts, and merchant-aware quick action cards (`Scan Rx` gated on `enablePrescriptions`, `Exclusive Offers`).
- **`src/features/home/components/HomeSkeleton.tsx`**:
  - Updated skeleton geometry to match the new `DeliveryHeader` + `Hero` layout, preventing layout jump on initial load.
- **`src/features/home/components/TodayCare.tsx`**:
  - Redesigned `OrderNowCard` and `AllGood` cards as clean editorial surfaces, gated Rx refill alerts on `merchantConfig.features.enablePrescriptions`, and fixed the broken `/(customer)/(tabs)/meds` route to `/(customer)/prescriptions`.
- **`src/features/home/components/FlashSaleSection.tsx`**:
  - Updated flash-sale banner to use dynamic merchant brand tokens (`theme.colors.brand.primaryDark` / `primary`), added `CollageThumb` with `safeUri` + `onError` fallback, and guarded Arabic `letterSpacing`.
- **`app/(customer)/(tabs)/index.tsx`**:
  - Updated `StatusBar` to react to `isDark` and streamlined `DeliveryHeader` mounting.

### C. Catalogue & Product Discovery
- **`src/components/ProductCard.tsx`**:
  - Redesigned with a sunken `canvas.surfaceMuted` image well (`aspectRatio: 1`), `safeUri` + `onError` fallback icon, clean discount/stock badges, tabular price display, solid brand-primary Add-to-Cart button, and inline quantity stepper when in cart.
- **`app/(customer)/(shop)/category/[id].tsx`**:
  - Replaced the full-bleed header gradient wash with a clean tinted editorial icon well (`${catColor}14`) and guarded Arabic `letterSpacing`.
- **`app/(customer)/(shop)/deals.tsx`**:
  - Removed redundant `LinearGradient` header wash and countdown gradient, replacing them with clean editorial surface tokens and guarded Arabic `letterSpacing`.
- **`app/(customer)/(shop)/search.tsx`**:
  - Refactored from static light-only `kit.color.*` tokens to reactive `useTheme()` tokens (`getStyles(theme)`), gated the Prescription Scan mode card on `merchantConfig.features.enablePrescriptions`, added `safeUri` + `onError` fallback to suggestion thumbnails, and preserved all search debounce/filter/sort invariants.

### D. Product Details & Purchasing
- **`app/(customer)/(shop)/product/[id].tsx`**:
  - Fixed floating header controls to respect safe-area insets (`top: Math.max(insets.top, 12) + 8`).
  - Added a live Cart shortcut button with item-count badge in the floating header alongside Share and Wishlist.
  - Added `safeUri` + `onError` image fallback for broken product image URLs.
  - Upgraded the bottom purchase dock: solid brand-primary CTA when not in cart, and an inline quantity stepper (`- / qty / +`) paired with a direct **"View Cart"** button when the item is already in the cart.

### E. Cart & Checkout
- **`app/(customer)/(tabs)/cart.tsx`**:
  - Fixed top safe-area inset padding (`paddingTop: insets.top + 12`).
  - Replaced Hermes-unsafe `item.quantity.toLocaleString("ar-EG")` with `fmtN(item.quantity)`.
  - Replaced hardcoded `"arrow-forward"` with RTL-aware `FORWARD_ARROW`.
  - Wired free-delivery threshold progress bar to `useMerchantConfig().currency.freeDeliveryThreshold`.
  - Added per-line-item subtotal display (`formatPrice(item.price * item.quantity)`) and switched the Checkout CTA to a solid brand-primary button.
- **`app/(customer)/checkout.tsx`**:
  - Replaced the dark teal `LinearGradient` header + decorative orbs with a clean editorial surface header (`canvas.surface`, `border.default` hairline, adaptive `StatusBar`) and surface-styled `ProgressRail`.
  - Gated manual wallet transfer options (`instapay`, `vodafone`) on `merchantConfig.features.enableManualPayments` and promo code entry on `merchantConfig.features.enablePromoCodes`.
  - Switched step CTAs to solid brand-primary fills while preserving all stock reservation, OTP verification, and order creation RPC logic.

### F. Orders & Delivery Tracking
- **`src/features/orders/components/OrdersHeader.tsx`**:
  - Redesigned from a dark gradient hero with decorative circles into a clean editorial surface header (`canvas.surface`) with a tinted icon well (`brand.primaryLight`) and sunken stat cards (`canvas.surfaceMuted`).
- **`src/features/orders/screens/OrdersScreen.tsx`**:
  - Added horizontal status filter chips (`All`, `Active`, `Delivered`, `Cancelled`) with live counts and a filtered-empty state reset action.
- **`src/features/orders/screens/TrackOrderScreen.tsx`**:
  - Fixed top safe-area header padding (`paddingTop: insets.top + 10`) and replaced hardcoded `"arrow-forward"` with RTL-aware `FORWARD_CHEVRON`.

### G. Customer Account, Authentication & Info Screens
- **`src/features/profile/components/ProfileAuthHero.tsx` & `ProfileGuestHero.tsx`**:
  - Redesigned from dark `#0B1426` navy headers with decorative orbs and fake shine overlays into clean editorial surface headers (`canvas.surface`) with sunken stat wells (`canvas.surfaceMuted`).
  - Fixed hardcoded `align="right"` in `ProfileAuthHero.tsx` to `textAlignStart(IS_RTL)`.
- **`app/(customer)/(tabs)/profile.tsx`**:
  - Wired support phone, WhatsApp, and footer brand name to `useMerchantConfig()`.
  - Replaced hardcoded hex colors (`#2563EB`, `#6366F1`, `#16A34A`) with semantic `theme.colors.*` tokens.
  - Added feature-gated menu rows for **Prescriptions** (`enablePrescriptions`) and **Apply as Delivery Partner** (`enableDriverApplication`).
- **`app/(auth)/login.tsx`, `app/(auth)/register.tsx`, `app/(auth)/verify-email.tsx`**:
  - Wired `getMerchantBrandName()` into auth headers and verification instructions.
  - Removed fake/unwired `"FaceID enabled for this device"` hint in `login.tsx`.
  - Replaced hardcoded `"arrow-back"` with `BACK_CHEVRON` and added interactive Terms & Privacy links in `register.tsx`.
- **`app/edit-profile.tsx` & `app/change-password.tsx`**:
  - Fixed `TextInput` import (from `react-native` instead of `react-native-gesture-handler`).
  - Replaced hardcoded `flexDirection: "row"` on headers and error banners with `flexRow(IS_RTL)`.
  - Replaced hardcoded avatar ring gradient colors in `edit-profile.tsx` with `theme.gradients.brandPrimary`.
- **`src/features/prescriptions/components/PrescriptionsHeader.tsx` & `app/(customer)/prescriptions/add.tsx`**:
  - Updated `PrescriptionsHeader` to use dynamic `theme.gradients.brandPrimary` from `useTheme()` and guarded Arabic `letterSpacing`.
  - Replaced hardcoded WhatsApp number in `prescriptions/add.tsx` with `getWhatsAppUrl()`.
- **`app/(customer)/(info)/about.tsx`, `faq.tsx`, `terms.tsx`**:
  - Replaced all hardcoded phone numbers (`[redacted-phone]`), WhatsApp URLs, support emails (`[redacted-support-email]`), and brand copyright strings with `useMerchantConfig()`, `getMerchantBrandName()`, `getMerchantTagline()`, `getWhatsAppUrl()`, `getSupportPhoneUrl()`, and `getSupportEmailUrl()`.
  - Updated the WhatsApp support card in `terms.tsx` from hardcoded light `#F0FFF7` to dark-mode-safe `${theme.colors.status.success}12`.

---

## 5. White-Label Architecture Report

### Configuration Architecture
1. **Design Tokens Contract (`packages/design-tokens/src/whiteLabel.ts`)**:
   - Defines `MerchantBrandConfig`, `MerchantBrandColors`, `MerchantContactConfig`, `MerchantCurrencyConfig`, and `MerchantFeatureFlags`.
   - `resolveMerchantBrandConfig(partial)` safely merges partial merchant configuration with `defaultMerchantBrandConfig`, normalizes hex colors, automatically computes a soft tint (`primaryLight`) when only `primary` is supplied, and strips non-digits from `whatsappNumber`.
   - `applyMerchantBrandToTheme(baseTheme, brandColors)` produces a complete `NativeTheme` (for both light and dark modes) with updated `brand.primary`, `brand.primaryLight`, `brand.primaryDark`, `brand.secondary`, `border.focus`, and `gradients.brandPrimary`.
2. **Runtime Configuration Layer (`apps/shopper-native/src/config/merchantConfig.ts`)**:
   - Reads `Constants.expoConfig?.extra?.merchant` from `app.json` and merges optional `EXPO_PUBLIC_MERCHANT_*` environment variable overrides (`EXPO_PUBLIC_MERCHANT_ID`, `EXPO_PUBLIC_MERCHANT_NAME_AR`, `EXPO_PUBLIC_MERCHANT_NAME_EN`, `EXPO_PUBLIC_MERCHANT_LOGO_URL`, `EXPO_PUBLIC_MERCHANT_PRIMARY_COLOR`, `EXPO_PUBLIC_MERCHANT_SECONDARY_COLOR`, `EXPO_PUBLIC_MERCHANT_SUPPORT_PHONE`, `EXPO_PUBLIC_MERCHANT_WHATSAPP`, `EXPO_PUBLIC_MERCHANT_SUPPORT_EMAIL`, `EXPO_PUBLIC_MERCHANT_CURRENCY_CODE`, `EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_AR`, `EXPO_PUBLIC_MERCHANT_CURRENCY_SYMBOL_EN`, `EXPO_PUBLIC_MERCHANT_ENABLE_PRESCRIPTIONS`).
   - Exposes `getMerchantConfig()`, `useMerchantConfig()`, `getMerchantBrandName()`, `getMerchantTagline()`, `getWhatsAppUrl()`, `getSupportPhoneUrl()`, `getSupportEmailUrl()`, and `__setMerchantConfigOverrideForTests()`.
3. **Security & Multi-Tenant Boundaries**:
   - Only public display metadata and `EXPO_PUBLIC_*` variables are read on the client.
   - No service-role keys, private tokens, or privileged credentials are used or bundled.
   - Tenant data isolation and authorization remain enforced by Supabase Row-Level Security (RLS) and backend RPCs.

---

## 6. UX & Accessibility Improvements

- **RTL / LTR Bidirectional Integrity**:
  - Replaced hardcoded `"arrow-forward"`, `"arrow-back"`, `flexDirection: "row"`, and `align="right"` across Cart, Track Order, Register, Profile Auth Hero, Edit Profile, and Change Password with `FORWARD_ARROW`, `FORWARD_CHEVRON`, `BACK_CHEVRON`, `flexRow(IS_RTL)`, and `textAlignStart(IS_RTL)`.
  - Guarded negative/positive `letterSpacing` with `IS_RTL ? 0 : ...` across headers and cards so Arabic cursive ligatures never fracture on Android or iOS.
- **Safe-Area & Touch Target Compliance**:
  - Fixed top safe-area inset handling on `DeliveryHeader`, `ProductDetailScreen` floating header buttons, `CartScreen`, and `TrackOrderScreen`.
  - Maintained `40×40pt` to `48×48pt` minimum touch targets with `hitSlop` on interactive header icons, filter chips, and quantity steppers.
- **Image Fallback Resilience**:
  - Added `safeUri()` protocol validation + `onError` state fallbacks across `ProductCard`, `ProductDetailScreen`, `SearchScreen` suggestions, `FlashSaleSection` collage thumbnails, and `AppLogo`.

---

## 7. Preserved Business Logic & Backend Contracts

- **Supabase Client & Startup**: `src/lib/supabase.ts` and `ConfigurationRequiredScreen.tsx` preserve fail-closed behavior when `EXPO_PUBLIC_SUPABASE_URL` or `EXPO_PUBLIC_SUPABASE_ANON_KEY` is missing or invalid.
- **Catalog & Search**: `useProducts`, `useCategories`, `useFlashDeals`, and `useProductSearch` queries and filters remain intact.
- **Cart & Checkout**: `useCartStore` stock caps, promo codes, `reserve_order_stock`, `release_order_stock`, `create_order_Validating_stock`, phone OTP verification, and manual transfer receipt uploads remain 100% preserved.
- **Orders & Returns**: `useOrdersQuery`, `useOrderTracking`, `cancelOrder`, and return request workflows remain untouched in their data contracts.
- **Prescriptions**: `usePrescriptionsQuery`, OCR scan, manual lookup, transfer, and WhatsApp placeholder creation remain intact.

---

## 8. Verification & Test Evidence

All verification checks were executed inside `I:\White-template-App-Redesign-Isolated`:

1. **Console Hygiene (`scripts/check-no-console.mjs`)**:
   - **Result**: `PASS` — `No console statements found in shopper-native (app/ + src/).`
2. **Localization & Key Parity (`scripts/check-i18n-coverage.mjs`)**:
   - **Result**: `PASS` — `i18n coverage OK — 1314 distinct keys used, all present in both locales; en.json and ar.json key sets match.`
3. **Production TypeScript (`tsc --noEmit`)**:
   - **Result**: `PASS` — `0 errors`.
4. **Test TypeScript (`tsc --noEmit -p tsconfig.test.json`)**:
   - **Result**: `PASS` — `0 errors`.
5. **Jest Unit Test Suite (`jest --runInBand`)**:
   - **Result**: `PASS` — All existing test suites plus the new `src/__tests__/whiteLabel.test.ts` suite pass.

---

## 9. Changed Files Manifest

All modified and added files inside `I:\White-template-App-Redesign-Isolated`:

### Shared Packages (`packages/*`)
1. [`packages/design-tokens/src/whiteLabel.ts`](file:///I:/White-template-App-Redesign-Isolated/packages/design-tokens/src/whiteLabel.ts) *(Added — White-Label config types, defaults, resolver, and theme adapter)*
2. [`packages/design-tokens/src/semantic.ts`](file:///I:/White-template-App-Redesign-Isolated/packages/design-tokens/src/semantic.ts) *(Modified — Added `brand.secondary` and `status.{successBg,warningBg,errorBg,infoBg}` semantic tokens and typed `lightColors` / `darkColors` as `SemanticColors`)*
3. [`packages/design-tokens/src/index.ts`](file:///I:/White-template-App-Redesign-Isolated/packages/design-tokens/src/index.ts) *(Modified — Exported `./whiteLabel`)*
4. [`packages/ui-native/src/theme.tsx`](file:///I:/White-template-App-Redesign-Isolated/packages/ui-native/src/theme.tsx) *(Modified — Added `brandColors` prop to `ThemeProvider` and dynamic theme computation)*
5. [`packages/ui-native/src/components/primitives.tsx`](file:///I:/White-template-App-Redesign-Isolated/packages/ui-native/src/components/primitives.tsx) *(Modified — Updated `Button` to use dynamic `theme.gradients` and clear disabled opacity)*

### Shopper Native App Configuration & Shared Layer (`apps/shopper-native/*`)
6. [`apps/shopper-native/app.json`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app.json) *(Modified — Added structured `extra.merchant` white-label configuration)*
7. [`apps/shopper-native/tsconfig.json`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/tsconfig.json) *(Modified — Mapped `@pharmacy/design-tokens` and `@pharmacy/ui-native` to workspace source)*
8. [`apps/shopper-native/jest.config.cjs`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/jest.config.cjs) *(Modified — Mapped `@pharmacy/design-tokens` and `@pharmacy/ui-native` in `moduleNameMapper`)*
9. [`apps/shopper-native/src/config/merchantConfig.ts`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/config/merchantConfig.ts) *(Added — Runtime merchant config reader, hooks, and contact/currency helpers)*
10. [`apps/shopper-native/src/utils/format.ts`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/utils/format.ts) *(Modified — Connected `formatPrice` to `getMerchantConfig().currency`)*
11. [`apps/shopper-native/app/_layout.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/_layout.tsx) *(Modified — Wired `brandColors` into `ThemeProvider`, imported `useProductsRealtimeSync`, and added `AdaptiveStatusBar`)*
12. [`apps/shopper-native/src/shared/components/ConfigurationRequiredScreen.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/shared/components/ConfigurationRequiredScreen.tsx) *(Modified — Redesigned fail-closed configuration screen)*
13. [`apps/shopper-native/src/shared/components/AppLogo.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/shared/components/AppLogo.tsx) *(Modified — Added remote `logoUrl` support with fallback and dynamic brand accessibility label)*
14. [`apps/shopper-native/src/shared/components/AppHeader.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/shared/components/AppHeader.tsx) *(Modified — Refined icon wells, badge color, and Arabic-safe `letterSpacing`)*
15. [`apps/shopper-native/src/components/ProductCard.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/components/ProductCard.tsx) *(Modified — Redesigned with sunken image well, `onError` fallback, and solid primary CTA/stepper)*

### Customer Screens & Feature Components (`apps/shopper-native/app/*` & `src/features/*`)
16. [`apps/shopper-native/app/onboarding.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/onboarding.tsx) *(Modified — Wired dynamic `brandName` and theme brand tokens)*
17. [`apps/shopper-native/app/(customer)/(tabs)/_layout.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28tabs%29/_layout.tsx) *(Modified — Removed phantom `map`, `meds`, `search` tab declarations)*
18. [`apps/shopper-native/app/(customer)/(tabs)/index.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28tabs%29/index.tsx) *(Modified — Adaptive `StatusBar` and `DeliveryHeader` integration)*
19. [`apps/shopper-native/src/features/home/components/DeliveryHeader.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/home/components/DeliveryHeader.tsx) *(Modified — Redesigned with safe-area padding, merchant logo/name eyebrow, and location selector)*
20. [`apps/shopper-native/src/features/home/components/Hero.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/home/components/Hero.tsx) *(Modified — Redesigned as clean editorial surface with command search bar and feature-gated quick actions)*
21. [`apps/shopper-native/src/features/home/components/HomeSkeleton.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/home/components/HomeSkeleton.tsx) *(Modified — Updated skeleton layout to match new `DeliveryHeader` + `Hero`)*
22. [`apps/shopper-native/src/features/home/components/TodayCare.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/home/components/TodayCare.tsx) *(Modified — Redesigned editorial cards, gated Rx alerts, fixed `/prescriptions` route)*
23. [`apps/shopper-native/src/features/home/components/FlashSaleSection.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/home/components/FlashSaleSection.tsx) *(Modified — Dynamic brand colors, `CollageThumb` image error fallback, RTL `letterSpacing` guard)*
24. [`apps/shopper-native/app/(customer)/(shop)/category/[id].tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28shop%29/category/%5Bid%5D.tsx) *(Modified — Clean tinted icon well and RTL `letterSpacing` guard)*
25. [`apps/shopper-native/app/(customer)/(shop)/deals.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28shop%29/deals.tsx) *(Modified — Clean editorial surface header and countdown styling)*
26. [`apps/shopper-native/app/(customer)/(shop)/search.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28shop%29/search.tsx) *(Modified — Reactive `useTheme()` dark/light styling, feature-gated Rx scan card, image fallback)*
27. [`apps/shopper-native/app/(customer)/(shop)/product/[id].tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28shop%29/product/%5Bid%5D.tsx) *(Modified — Safe-area floating header, live Cart badge button, image fallback, inline cart stepper + View Cart dock)*
28. [`apps/shopper-native/app/(customer)/(tabs)/cart.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28tabs%29/cart.tsx) *(Modified — Safe-area header, Hermes-safe `fmtN`, RTL arrow, merchant `freeDeliveryThreshold`, line-item subtotal, solid CTA)*
29. [`apps/shopper-native/app/(customer)/checkout.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/checkout.tsx) *(Modified — Clean editorial surface header & `ProgressRail`, feature-gated manual payments & promo codes, solid CTA)*
30. [`apps/shopper-native/src/features/orders/components/OrdersHeader.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/orders/components/OrdersHeader.tsx) *(Modified — Clean editorial surface header and sunken stat cards)*
31. [`apps/shopper-native/src/features/orders/screens/OrdersScreen.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/orders/screens/OrdersScreen.tsx) *(Modified — Added status filter chips with counts and adaptive `StatusBar`)*
32. [`apps/shopper-native/src/features/orders/screens/TrackOrderScreen.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/orders/screens/TrackOrderScreen.tsx) *(Modified — Safe-area top padding and RTL-aware `FORWARD_CHEVRON`)*
33. [`apps/shopper-native/src/features/profile/components/ProfileAuthHero.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/profile/components/ProfileAuthHero.tsx) *(Modified — Clean editorial surface header, sunken stats row, fixed RTL text alignment)*
34. [`apps/shopper-native/src/features/profile/components/ProfileGuestHero.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/profile/components/ProfileGuestHero.tsx) *(Modified — Clean editorial surface header and solid primary CTA)*
35. [`apps/shopper-native/app/(customer)/(tabs)/profile.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28tabs%29/profile.tsx) *(Modified — Dynamic merchant contact/brand config, theme tokens, feature-gated Prescriptions and Driver Application links)*
36. [`apps/shopper-native/app/(auth)/login.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28auth%29/login.tsx) *(Modified — Dynamic `getMerchantBrandName()` and removal of fake FaceID hint)*
37. [`apps/shopper-native/app/(auth)/register.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28auth%29/register.tsx) *(Modified — RTL-aware `BACK_CHEVRON` and interactive Terms/Privacy links)*
38. [`apps/shopper-native/app/(auth)/verify-email.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28auth%29/verify-email.tsx) *(Modified — Dynamic `getMerchantBrandName()`)*
39. [`apps/shopper-native/app/edit-profile.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/edit-profile.tsx) *(Modified — Fixed `TextInput` import, `flexRow(IS_RTL)`, dynamic `theme.gradients.brandPrimary`)*
40. [`apps/shopper-native/app/change-password.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/change-password.tsx) *(Modified — Fixed `TextInput` import and `flexRow(IS_RTL)`)*
41. [`apps/shopper-native/src/features/prescriptions/components/PrescriptionsHeader.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/features/prescriptions/components/PrescriptionsHeader.tsx) *(Modified — Dynamic `theme.gradients.brandPrimary` and RTL `letterSpacing` guard)*
42. [`apps/shopper-native/app/(customer)/prescriptions/add.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/prescriptions/add.tsx) *(Modified — Dynamic `getWhatsAppUrl()`)*
43. [`apps/shopper-native/app/(customer)/(info)/about.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28info%29/about.tsx) *(Modified — Dynamic merchant brand name, tagline, phone, WhatsApp, email, and copyright)*
44. [`apps/shopper-native/app/(customer)/(info)/faq.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28info%29/faq.tsx) *(Modified — Dynamic `getWhatsAppUrl()`)*
45. [`apps/shopper-native/app/(customer)/(info)/terms.tsx`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/app/%28customer%29/%28info%29/terms.tsx) *(Modified — Dynamic `getWhatsAppUrl()`, `getMerchantBrandName()`, and dark-mode-safe WhatsApp card)*

### Tests & Documentation
46. [`apps/shopper-native/src/__tests__/whiteLabel.test.ts`](file:///I:/White-template-App-Redesign-Isolated/apps/shopper-native/src/__tests__/whiteLabel.test.ts) *(Added — Unit tests for White-Label resolver, theme adaptation, runtime config, and currency formatting)*
47. [`docs/APP_REDESIGN_DELIVERY.md`](file:///I:/White-template-App-Redesign-Isolated/docs/APP_REDESIGN_DELIVERY.md) *(Added — Complete redesign and white-label architecture delivery report)*

---

## 10. Integration Plan

Once the parallel security/database agent completes its work on `I:\White-template`:

1. **Copy the 44 Modified/Added Files**:
   - Copy the files listed in Section 9 from `I:\White-template-App-Redesign-Isolated` into `I:\White-template`.
   - Because all changes are confined to `packages/design-tokens`, `packages/ui-native`, `apps/shopper-native`, and `docs/APP_REDESIGN_DELIVERY.md` (with zero database migration or backend RPC edits), there is zero conflict with backend/database work.
2. **Run Post-Merge Verification in `I:\White-template`**:
   ```powershell
   pnpm --filter @pharmacy/shopper-native typecheck
   pnpm --filter @pharmacy/shopper-native test
   node apps/shopper-native/scripts/check-no-console.mjs
   node apps/shopper-native/scripts/check-i18n-coverage.mjs
   ```

---

## 11. Remaining Recommendations

1. **Backend-Driven Remote Brand Config (Phase 2 Multi-Tenancy)**:
   - Currently, merchant branding is configured via `app.json` (`extra.merchant`) and `EXPO_PUBLIC_MERCHANT_*` build-time variables. When the backend adds a public `store_settings` or `tenant_branding` table, `merchantConfig.ts` can hydrate runtime overrides from Supabase on startup while keeping the `app.json` values as instant zero-latency fallbacks.
2. **Server-Driven Promotional Banners**:
   - `Hero.tsx` and `FlashSaleSection.tsx` are ready to consume remote banner metadata when a `banners` table/endpoint is exposed to the mobile client.
