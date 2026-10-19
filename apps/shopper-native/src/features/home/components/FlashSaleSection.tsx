/**
 * FlashSaleSection — White-label editorial offers banner + product rail.
 *
 * Uses dynamic merchant brand colors (`theme.colors.brand.*`), guards collage
 * product images with `safeUri` + `onError` fallback, and preserves the live
 * countdown timer when a sale campaign is active.
 */

import React, { memo, useCallback, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  PressableScale,
  Text as UIText,
  useTheme,
  SkeletonCard,
  type NativeTheme,
} from "@pharmacy/ui-native";
import { theme as legacyTheme } from "@pharmacy/design-tokens";
import { flexRow, isRtl, textAlignStart, FORWARD_CHEVRON } from "@/utils/layout";
import { safeUri } from "@/utils/format";
import { useScreenLayout } from "@/utils/responsive";
import { ProductCard } from "@/components/ProductCard";
import { HomeSectionHeader } from "./HomeSectionHeader";
import { sectionStyles, cntStyles as cs } from "./home.styles";
import { useEndOfDayCountdown } from "../hooks/useEndOfDayCountdown";
import { fetchProductsPage, productKeys, type NativeProduct } from "@/features/products";

const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);

// ─── Countdown unit ───────────────────────────────────────────────────────────

const CountdownUnit = memo(function CountdownUnit({
  value,
  label,
}: {
  value: string;
  label: string;
}) {
  return (
    <View style={cs.unit}>
      <View style={cs.cell}>
        <UIText style={cs.value}>{value}</UIText>
      </View>
      <UIText style={cs.unitLabel}>{label}</UIText>
    </View>
  );
});

const CountdownDisplay = memo(function CountdownDisplay() {
  const { t } = useTranslation();
  const { h, m, s } = useEndOfDayCountdown();
  return (
    <View style={cs.timerRow}>
      <CountdownUnit value={h} label={t("home.flashHrs")} />
      <UIText style={cs.colon}>:</UIText>
      <CountdownUnit value={m} label={t("home.flashMin")} />
      <UIText style={cs.colon}>:</UIText>
      <CountdownUnit value={s} label={t("home.flashSec")} />
    </View>
  );
});

// ─── Collage image item with safe fallback ────────────────────────────────────

const CollageThumb = memo(function CollageThumb({
  uri,
  style,
  theme,
}: {
  uri: string;
  style: object;
  theme: NativeTheme;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <View
      style={[
        s.collageItem,
        {
          backgroundColor: theme.colors.canvas.surface,
          borderColor: theme.colors.border.subtle,
        },
        style,
      ]}
    >
      {failed ? (
        <View style={s.collageFallback}>
          <Ionicons
            name="pricetag-outline"
            size={20}
            color={theme.colors.brand.primary}
          />
        </View>
      ) : (
        <Image
          source={{ uri }}
          style={{ width: "100%", height: "100%" }}
          contentFit="contain"
          transition={180}
          onError={() => setFailed(true)}
        />
      )}
    </View>
  );
});

// ─── Offer banner card ────────────────────────────────────────────────────────

interface OfferBannerCardProps {
  products: NativeProduct[];
  onShopNow: () => void;
  pagePad: number;
  isSale: boolean;
}

const OfferBannerCard = memo(function OfferBannerCard({
  products,
  onShopNow,
  pagePad,
  isSale,
}: OfferBannerCardProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();

  const collageItems = products
    .filter((p) => Boolean(safeUri(p.imageUrl)))
    .slice(0, 3);

  return (
    <View style={{ marginHorizontal: pagePad }}>
      <View
        style={[
          s.bannerCard,
          {
            backgroundColor: theme.colors.brand.primaryDark,
            borderColor: theme.colors.brand.primary,
          },
          theme.shadows[2],
        ]}
      >
        {/* ── Text side ── */}
        <View style={s.bannerText}>
          <View style={[s.eyebrowPill, { flexDirection: flexRow(IS_RTL) }]}>
            <Ionicons
              name={isSale ? "flash" : "sparkles"}
              size={11}
              color="#FFFFFF"
            />
            <UIText style={s.bannerEyebrow}>
              {isSale
                ? t("home.flashBannerEyebrow")
                : t("home.flashNewBannerEyebrow")}
            </UIText>
          </View>

          <UIText style={s.bannerHeadline} numberOfLines={2}>
            {isSale
              ? t("home.flashBannerHeadline")
              : t("home.flashNewBannerHeadline")}
          </UIText>

          <UIText style={s.bannerDiscount}>
            {isSale ? "50%" : t("home.flashNewBadge")}
          </UIText>

          <PressableScale
            onPress={() => {
              if (Platform.OS !== "web")
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
                  () => {},
                );
              onShopNow();
            }}
            scaleTo={0.96}
            accessibilityRole="button"
            accessibilityLabel={t("home.flashShopNow")}
            style={s.shopNowBtn}
          >
            <UIText
              style={[s.shopNowText, { color: theme.colors.brand.primaryDark }]}
            >
              {t("home.flashShopNow")}
            </UIText>
            <Ionicons
              name={FORWARD_CHEVRON}
              size={13}
              color={theme.colors.brand.primaryDark}
            />
          </PressableScale>
        </View>

        {/* ── Product collage ── */}
        {collageItems.length > 0 && (
          <View style={s.collage}>
            {collageItems.map((p, i) => (
              <CollageThumb
                key={p.id}
                uri={safeUri(p.imageUrl)!}
                theme={theme}
                style={[
                  i === 0 && s.collageItemLarge,
                  i === 1 && s.collageItemMid,
                  i === 2 && s.collageItemSmall,
                ]}
              />
            ))}
          </View>
        )}
      </View>
    </View>
  );
});

// ─── Product rail item ────────────────────────────────────────────────────────

const FlashSaleItem = memo(function FlashSaleItem({
  item,
  lang,
  onPress,
}: {
  item: NativeProduct;
  lang: "ar" | "en";
  onPress: (id: string) => void;
}) {
  const handlePress = useCallback(() => onPress(item.id), [item.id, onPress]);
  return (
    <View style={s.itemWrap}>
      <ProductCard
        product={item}
        lang={lang}
        badge="sale"
        onPress={handlePress}
      />
    </View>
  );
});

// ─── FlashSaleSection ─────────────────────────────────────────────────────────

const FLASH_SALE_LIMIT = 8;
const STALE_MS = 90_000;

interface FlashSaleSectionProps {
  onProductPress: (id: string) => void;
  onViewAll?: () => void;
}

export const FlashSaleSection = memo(function FlashSaleSection({
  onProductPress,
  onViewAll,
}: FlashSaleSectionProps) {
  const { t, i18n } = useTranslation();
  const { theme } = useTheme();
  const lang = i18n.language === "en" ? ("en" as const) : ("ar" as const);
  const { pagePad } = useScreenLayout();

  const { data, isLoading } = useQuery<{ items: NativeProduct[]; isSale: boolean }>({
    queryKey: productKeys.flashSale(FLASH_SALE_LIMIT),
    queryFn: async () => {
      const salePage = await fetchProductsPage({
        isSale: true,
        sortBy: "price_asc",
        pageSize: FLASH_SALE_LIMIT,
      });
      if (salePage.products.length > 0)
        return { items: salePage.products, isSale: true };

      const newestPage = await fetchProductsPage({
        sortBy: "newest",
        pageSize: FLASH_SALE_LIMIT,
      });
      return { items: newestPage.products, isSale: false };
    },
    staleTime: STALE_MS,
  });

  const items = data?.items ?? [];
  const isSale = data?.isSale ?? true;

  const renderFlashItem = useCallback(
    ({ item }: { item: NativeProduct }) => (
      <FlashSaleItem item={item} lang={lang} onPress={onProductPress} />
    ),
    [lang, onProductPress],
  );

  const handleViewAll = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    onViewAll?.();
  }, [onViewAll]);

  if (isLoading)
    return (
      <View style={sectionStyles.wrap}>
        <HomeSectionHeader
          eyebrow={t("home.flashEnds")}
          title={t("home.flashTitle")}
          icon="flash"
          accent={theme.colors.status.error}
        />
        <View style={{ paddingHorizontal: pagePad }}>
          <SkeletonCard lines={2} style={{ height: 180, borderRadius: 20 }} />
        </View>
      </View>
    );

  if (items.length === 0)
    return (
      <View style={sectionStyles.wrap}>
        <HomeSectionHeader
          title={t("home.flashTitle")}
          icon="flash"
          accent={theme.colors.status.error}
        />
        <View style={{ paddingHorizontal: pagePad }}>
          <View
            style={[
              s.emptyCard,
              {
                backgroundColor: theme.colors.canvas.surface,
                borderColor: theme.colors.border.default,
              },
            ]}
          >
            <View
              style={[
                s.emptyIconRing,
                { backgroundColor: `${theme.colors.status.error}14` },
              ]}
            >
              <Ionicons
                name="flash-outline"
                size={22}
                color={theme.colors.status.error}
              />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <UIText
                weight="bold"
                style={[
                  s.emptyTitle,
                  { color: theme.colors.text.primary, textAlign: TEXT_START },
                ]}
              >
                {t("home.flashEmptyTitle")}
              </UIText>
              <UIText
                style={[
                  s.emptySubtitle,
                  { color: theme.colors.text.secondary, textAlign: TEXT_START },
                ]}
              >
                {t("home.flashEmptySubtitle")}
              </UIText>
            </View>
          </View>
        </View>
      </View>
    );

  return (
    <View style={sectionStyles.wrap}>
      <HomeSectionHeader
        eyebrow={isSale ? t("home.flashEnds") : undefined}
        title={isSale ? t("home.flashTitle") : t("home.flashNewTitle")}
        icon={isSale ? "flash" : "sparkles"}
        accent={isSale ? theme.colors.status.error : theme.colors.brand.primary}
        rightSlot={isSale ? <CountdownDisplay /> : undefined}
        onMore={onViewAll}
      />

      <OfferBannerCard
        products={items}
        onShopNow={handleViewAll}
        pagePad={pagePad}
        isSale={isSale}
      />

      <View style={s.railContainer}>
        <FlashList
          data={items}
          keyExtractor={(p) => p.id}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: pagePad,
            paddingVertical: 4,
          }}
          renderItem={renderFlashItem}
        />
      </View>
    </View>
  );
});

const s = StyleSheet.create({
  bannerCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
    minHeight: 158,
    flexDirection: flexRow(IS_RTL),
    alignItems: "stretch",
    padding: 18,
    gap: 12,
  },
  bannerText: {
    flex: 1,
    gap: 6,
    justifyContent: "center",
  },
  eyebrowPill: {
    alignItems: "center",
    gap: 4,
    alignSelf: IS_RTL ? "flex-end" : "flex-start",
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  bannerEyebrow: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 10.5,
    lineHeight: 14,
    color: "#FFFFFF",
    textAlign: TEXT_START,
    letterSpacing: IS_RTL ? 0 : 0.6,
    includeFontPadding: false,
  },
  bannerHeadline: {
    fontFamily: legacyTheme.fonts.black,
    fontSize: 15,
    lineHeight: 21,
    color: "#FFFFFF",
    textAlign: TEXT_START,
    includeFontPadding: false,
  },
  bannerDiscount: {
    fontFamily: legacyTheme.fonts.black,
    fontSize: 36,
    lineHeight: 42,
    color: "#FFFFFF",
    textAlign: TEXT_START,
    letterSpacing: IS_RTL ? 0 : -0.8,
    includeFontPadding: false,
  },
  shopNowBtn: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    gap: 5,
    alignSelf: IS_RTL ? "flex-end" : "flex-start",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 9999,
    backgroundColor: "#FFFFFF",
    marginTop: 4,
  },
  shopNowText: {
    fontFamily: legacyTheme.fonts.black,
    fontSize: 13,
    lineHeight: 17,
    includeFontPadding: false,
  },
  collage: {
    width: 126,
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  collageItem: {
    position: "absolute",
    borderRadius: 12,
    borderWidth: 1,
    padding: 6,
    overflow: "hidden",
  },
  collageFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  collageItemLarge: {
    width: 86,
    height: 86,
    top: -4,
    ...(IS_RTL ? { start: 8 } : { end: 8 }),
    zIndex: 3,
  },
  collageItemMid: {
    width: 68,
    height: 68,
    bottom: -4,
    ...(IS_RTL ? { end: 6 } : { start: 6 }),
    zIndex: 2,
  },
  collageItemSmall: {
    width: 54,
    height: 54,
    bottom: 6,
    ...(IS_RTL ? { start: 2 } : { end: 2 }),
    zIndex: 1,
  },
  railContainer: {
    marginTop: 14,
  },
  itemWrap: {
    width: 172,
    ...(IS_RTL ? { marginLeft: 12 } : { marginRight: 12 }),
  },
  emptyCard: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    gap: 14,
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
  },
  emptyIconRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { fontSize: 14, lineHeight: 19 },
  emptySubtitle: { fontSize: 12, lineHeight: 17 },
});
