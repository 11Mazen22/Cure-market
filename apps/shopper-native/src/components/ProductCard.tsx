/**
 * ProductCard — primary commerce catalogue surface (Home, Search, Category,
 * Deals, Wishlist).
 *
 * Designed in the V2/V4 Clinical Calm editorial language:
 *   - Clean sunken image well (`canvas.surfaceMuted`) with subtle hairline border
 *     and safe fallback when `imageUrl` is missing or 404s.
 *   - Category & verification indicator, low-stock urgency strip driven by
 *     real `stock` count (1..5 units), and real rating display when present.
 *   - Brand-primary Add-to-Cart button that expands into an inline quantity
 *     stepper with haptic feedback.
 *   - Merchant-aware `formatPrice()` currency presentation.
 */
import React, { memo, useCallback, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import { useTranslation } from "react-i18next";
import { Text as UIText, useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { isRtl, flexRow, textAlignStart } from "@/utils/layout";
import { formatPrice, safeUri } from "@/utils/format";
import { useCartStore } from "@/stores/cart";
import { useWishlistStore } from "@/stores/wishlist";
import type { NativeProduct } from "@/features/products/types";

const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);
const DEFAULT_BLURHASH = "L6PZfSi_.AyE_3t7t7R**0o#DgR4";
const LOW_STOCK_THRESHOLD = 5;

export type CardBadge = "sale" | "new" | "bestseller";

export interface ProductCardProps {
  product: NativeProduct;
  lang?: "ar" | "en";
  badge?: CardBadge;
  discountPercent?: number;
  onPress?: () => void;
  style?: object;
}

// ─── HeartButton ────────────────────────────────────────────────────────────

const HeartButton = memo(function HeartButton({ product, theme }: { product: NativeProduct; theme: NativeTheme }) {
  const liked = useWishlistStore((s) => s.items.some((p) => p.id === product.id));
  const toggle = useWishlistStore((s) => s.toggle);
  const { t } = useTranslation();
  const scale = useSharedValue(1);

  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const handlePress = useCallback(() => {
    scale.value = withSequence(
      withSpring(1.3, { damping: 6, stiffness: 500 }),
      withSpring(1, { damping: 12, stiffness: 300 }),
    );
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    toggle(product);
  }, [product, scale, toggle]);

  return (
    <Pressable
      onPress={handlePress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={liked ? t("product.removeFromWishlist") : t("product.addToWishlist")}
      style={[
        s.heartBtn,
        {
          backgroundColor: theme.colors.canvas.surface,
          borderColor: liked ? `${theme.colors.status.error}35` : theme.colors.border.subtle,
        },
      ]}
    >
      <Animated.View style={animStyle}>
        <Ionicons
          name={liked ? "heart" : "heart-outline"}
          size={15}
          color={liked ? theme.colors.status.error : theme.colors.text.secondary}
        />
      </Animated.View>
    </Pressable>
  );
});

// ─── CartControl — capsule that expands into a stepper ─────────────────────

const CartControl = memo(function CartControl({ product, theme }: { product: NativeProduct; theme: NativeTheme }) {
  const { t } = useTranslation();
  const cartItem = useCartStore((s) => s.items.find((i) => i.productId === product.id));
  const addItem = useCartStore((s) => s.addItem);
  const updateQty = useCartStore((s) => s.updateQty);
  const removeItem = useCartStore((s) => s.removeItem);
  const qty = cartItem ? cartItem.quantity : 0;

  const [justAdded, setJustAdded] = useState(false);
  const pulse = useSharedValue(1);
  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));

  const handleAdd = useCallback(() => {
    if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    pulse.value = withSequence(withSpring(0.86, { damping: 8, stiffness: 500 }), withSpring(1, { damping: 10, stiffness: 260 }));
    addItem(product, 1);
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 620);
  }, [addItem, product, pulse]);

  const handleIncrement = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    updateQty(product.id, qty + 1);
  }, [updateQty, product.id, qty]);

  const handleDecrement = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    if (qty > 1) updateQty(product.id, qty - 1);
    else removeItem(product.id);
  }, [updateQty, removeItem, product.id, qty]);

  if (qty === 0) {
    return (
      <Animated.View style={pulseStyle}>
        <Pressable
          onPress={handleAdd}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t("product.addToCart", { defaultValue: "Add to cart" })}
          style={[s.addBtn, { backgroundColor: theme.colors.brand.primary }]}
        >
          {justAdded ? (
            <Animated.View entering={FadeIn.duration(120)}>
              <Ionicons name="checkmark" size={18} color="#FFFFFF" />
            </Animated.View>
          ) : (
            <Ionicons name="add" size={18} color="#FFFFFF" />
          )}
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <Animated.View
      style={[
        s.stepper,
        {
          backgroundColor: theme.colors.brand.primaryLight,
          borderColor: `${theme.colors.brand.primary}45`,
        },
        pulseStyle,
      ]}
    >
      <Pressable onPress={handleDecrement} hitSlop={6} style={s.stepBtn}>
        <Ionicons
          name={qty === 1 ? "trash-outline" : "remove"}
          size={14}
          color={theme.colors.brand.primary}
        />
      </Pressable>
      <UIText weight="extrabold" style={[s.stepQty, { color: theme.colors.brand.primaryDark }]}>
        {qty}
      </UIText>
      <Pressable onPress={handleIncrement} hitSlop={6} style={s.stepBtn}>
        <Ionicons name="add" size={14} color={theme.colors.brand.primary} />
      </Pressable>
    </Animated.View>
  );
});

// ─── ProductCard ─────────────────────────────────────────────────────────────

export const ProductCard = memo(function ProductCard({
  product,
  lang = "ar",
  badge,
  discountPercent,
  onPress,
  style,
}: ProductCardProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const [imgFailed, setImgFailed] = useState(false);

  const displayName =
    (lang === "en"
      ? product.nameEn || product.nameAr || product.name
      : product.nameAr || product.nameEn || product.name) ?? "";
  const categoryLabel =
    lang === "en" ? product.categoryNameEn || product.categoryName : product.categoryName;

  const effectiveBadge: CardBadge | undefined =
    badge ??
    (product.hasActivePromotion ? "sale" : undefined) ??
    (product.isNew ? "new" : undefined) ??
    (product.isBestseller ? "bestseller" : undefined);
  const effectiveDiscount =
    discountPercent != null ? discountPercent : product.discountPercent ?? undefined;
  const basePrice =
    product.hasActivePromotion && product.basePrice > product.price ? product.basePrice : null;
  const isLowStock =
    product.inStock && product.stock > 0 && product.stock <= LOW_STOCK_THRESHOLD;
  const hasRating = typeof product.ratingAvg === "number" && !!product.ratingCount;

  const badgeTone =
    effectiveBadge === "sale"
      ? theme.colors.status.error
      : effectiveBadge === "new"
      ? theme.colors.brand.primary
      : theme.colors.brand.accent;

  const validImgUri = safeUri(product.imageUrl);

  const cardScale = useSharedValue(1);
  const cardAnim = useAnimatedStyle(() => ({
    transform: [{ scale: cardScale.value }],
  }));

  const onPressIn = useCallback(() => {
    cardScale.value = withSpring(0.98, { damping: 15, stiffness: 420 });
  }, [cardScale]);
  const onPressOut = useCallback(() => {
    cardScale.value = withSpring(1.0, { damping: 16, stiffness: 320 });
  }, [cardScale]);

  return (
    <Pressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="link"
      accessibilityLabel={displayName}
      style={{ flex: 1 }}
    >
      <Animated.View
        style={[
          s.card,
          {
            backgroundColor: theme.colors.canvas.surface,
            borderColor: theme.colors.border.default,
          },
          theme.shadows[1],
          style,
          cardAnim,
        ]}
      >
        {/* ── Image well ── */}
        <View style={s.imgOuter}>
          <View
            style={[
              s.imgTile,
              {
                backgroundColor: theme.colors.canvas.surfaceMuted,
                borderColor: theme.colors.border.subtle,
              },
            ]}
          >
            {validImgUri && !imgFailed ? (
              <Image
                source={{ uri: validImgUri }}
                style={s.img}
                placeholder={DEFAULT_BLURHASH}
                contentFit="contain"
                transition={180}
                cachePolicy="memory-disk"
                onError={() => setImgFailed(true)}
              />
            ) : (
              <View style={s.imgPlaceholder}>
                <View
                  style={[
                    s.placeholderCircle,
                    { backgroundColor: theme.colors.canvas.surface },
                  ]}
                >
                  <Ionicons
                    name="cube-outline"
                    size={24}
                    color={theme.colors.text.muted}
                  />
                </View>
              </View>
            )}

            {!product.inStock && (
              <View
                style={[
                  s.oosOverlay,
                  {
                    backgroundColor: theme.isDark
                      ? "rgba(11,18,16,0.78)"
                      : "rgba(246,248,251,0.86)",
                  },
                ]}
              >
                <View
                  style={[
                    s.oosPill,
                    {
                      backgroundColor: theme.colors.canvas.surface,
                      borderColor: theme.colors.border.default,
                    },
                  ]}
                >
                  <UIText
                    weight="bold"
                    style={{ color: theme.colors.text.secondary, fontSize: 10 }}
                  >
                    {t("product.outOfStock")}
                  </UIText>
                </View>
              </View>
            )}

            {isLowStock && (
              <View
                style={[
                  s.stockStrip,
                  { backgroundColor: theme.colors.status.warningBg },
                ]}
              >
                <UIText
                  weight="bold"
                  style={[s.stockStripText, { color: theme.colors.status.warning }]}
                  numberOfLines={1}
                >
                  {t("product.stockRemaining", { count: product.stock })}
                </UIText>
              </View>
            )}
          </View>

          {effectiveBadge && (
            <View style={[s.badge, { backgroundColor: badgeTone }]}>
              {effectiveBadge === "sale" && (
                <Ionicons name="pricetag" size={9} color="#FFFFFF" />
              )}
              {effectiveBadge === "bestseller" && (
                <Ionicons name="star" size={9} color="#FFFFFF" />
              )}
              <UIText weight="extrabold" style={s.badgeText}>
                {effectiveBadge === "sale"
                  ? effectiveDiscount
                    ? `-${effectiveDiscount}%`
                    : t("product.sale")
                  : effectiveBadge === "new"
                  ? t("product.new")
                  : t("product.bestseller")}
              </UIText>
            </View>
          )}

          <HeartButton product={product} theme={theme} />
        </View>

        {/* ── Info ── */}
        <View style={s.info}>
          {Boolean(categoryLabel) && (
            <View style={[s.trustRow, { flexDirection: flexRow(IS_RTL) }]}>
              <Ionicons
                name="checkmark-circle"
                size={11}
                color={theme.colors.brand.primary}
              />
              <UIText
                numberOfLines={1}
                style={[
                  s.categoryText,
                  { color: theme.colors.text.muted, textAlign: TEXT_START },
                ]}
              >
                {categoryLabel}
              </UIText>
            </View>
          )}

          <UIText
            weight="bold"
            numberOfLines={2}
            style={[
              s.nameLabel,
              { color: theme.colors.text.primary, textAlign: TEXT_START },
            ]}
          >
            {displayName}
          </UIText>

          {hasRating && (
            <View style={[s.ratingRow, { flexDirection: flexRow(IS_RTL) }]}>
              <Ionicons name="star" size={11} color={theme.colors.status.warning} />
              <UIText style={[s.ratingText, { color: theme.colors.text.secondary }]}>
                {product.ratingAvg!.toFixed(1)} ({product.ratingCount})
              </UIText>
            </View>
          )}

          <View style={[s.bottomRow, { flexDirection: flexRow(IS_RTL) }]}>
            <View style={s.priceCol}>
              <UIText
                weight="extrabold"
                numberOfLines={1}
                style={[
                  s.price,
                  {
                    color: basePrice
                      ? theme.colors.brand.primary
                      : theme.colors.text.primary,
                    textAlign: TEXT_START,
                  },
                ]}
              >
                {formatPrice(product.price, lang)}
              </UIText>
              {basePrice !== null && (
                <UIText
                  style={[
                    s.priceStruck,
                    { color: theme.colors.text.muted, textAlign: TEXT_START },
                  ]}
                >
                  {formatPrice(basePrice, lang)}
                </UIText>
              )}
            </View>
            {product.inStock && <CartControl product={product} theme={theme} />}
          </View>
        </View>
      </Animated.View>
    </Pressable>
  );
});

export default ProductCard;

const s = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
  },
  imgOuter: {
    width: "100%",
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 2,
    position: "relative",
  },
  imgTile: {
    width: "100%",
    height: 128,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    padding: 8,
  },
  img: { width: "100%", height: "100%" },
  imgPlaceholder: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  placeholderCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: 14,
    ...(IS_RTL ? { end: 14 } : { start: 14 }),
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 10,
    lineHeight: 12,
    color: "#FFFFFF",
    includeFontPadding: false,
  },
  heartBtn: {
    position: "absolute",
    top: 14,
    ...(IS_RTL ? { start: 14 } : { end: 14 }),
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  stockStrip: {
    position: "absolute",
    bottom: 0,
    start: 0,
    end: 0,
    paddingVertical: 3,
    paddingHorizontal: 6,
    alignItems: "center",
  },
  stockStripText: {
    fontSize: 10,
    lineHeight: 13,
    includeFontPadding: false,
  },
  oosOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  oosPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
    borderWidth: 1,
  },
  info: {
    paddingHorizontal: 11,
    paddingTop: 8,
    paddingBottom: 11,
    gap: 3,
    flex: 1,
    justifyContent: "space-between",
  },
  trustRow: { alignItems: "center", gap: 4 },
  categoryText: {
    fontSize: 10.5,
    lineHeight: 14,
    includeFontPadding: false,
    flexShrink: 1,
  },
  nameLabel: {
    fontSize: 13,
    lineHeight: 18,
    minHeight: 36,
    letterSpacing: IS_RTL ? 0 : -0.1,
    includeFontPadding: false,
  },
  ratingRow: { alignItems: "center", gap: 3 },
  ratingText: { fontSize: 10.5, lineHeight: 14, includeFontPadding: false },
  bottomRow: {
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginTop: 4,
    gap: 6,
  },
  priceCol: { flex: 1, gap: 1 },
  price: {
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: IS_RTL ? 0 : -0.2,
    includeFontPadding: false,
  },
  priceStruck: {
    fontSize: 10.5,
    lineHeight: 13,
    textDecorationLine: "line-through",
    includeFontPadding: false,
  },
  addBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  stepper: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    justifyContent: "space-between",
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    width: 84,
    paddingHorizontal: 3,
  },
  stepBtn: {
    width: 26,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  stepQty: { fontSize: 12, includeFontPadding: false },
});
