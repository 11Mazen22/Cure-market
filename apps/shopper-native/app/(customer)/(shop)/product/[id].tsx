/**
 * Product Detail — Editorial V2/V4 product showcase & purchasing experience.
 *
 * Features:
 *   - Safe-area-aware floating header controls (Back, Wishlist Heart, and
 *     live Cart badge shortcut).
 *   - Clean sunken gallery well with `safeUri` + `onError` fallback.
 *   - Clear stock status, low-stock urgency indicator (1..5 units), ratings,
 *     and expandable pharmacist/store verification details.
 *   - Solid primary sticky purchase dock that transitions into a quantity
 *     stepper + direct "View Basket" action once in cart.
 */
import React, { useMemo, useEffect, useCallback, useState } from "react";
import { View, StyleSheet, ScrollView, Platform, Pressable } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Image } from "expo-image";
import Animated, {
  FadeIn,
  FadeInDown,
  SlideInDown,
  SlideOutDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";

import { Text, Button, Badge, Skeleton, EmptyState, useTheme } from "@pharmacy/ui-native";
import { isRtl, flexRow, textAlignStart, BACK_CHEVRON, FORWARD_CHEVRON } from "@/utils/layout";
import { useScreenLayout } from "@/utils/responsive";
import { formatPrice, safeUri } from "@/utils/format";

import { useProduct } from "@/features/products/hooks/useProduct";
import { useRelatedProducts } from "@/features/recommendations/hooks/useRelatedProducts";
import { useRecentlyViewedStore } from "@/features/products/stores/recentlyViewedStore";
import { useCartStore, type CartState, type CartItem } from "@/stores/cart";
import { useWishlistStore, type WishlistState } from "@/stores/wishlist";
import type { NativeProduct } from "@/services/productsApi";
import { ProductCard } from "@/components/ProductCard";

const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);
const DEFAULT_BLURHASH = "L6PZfSi_.AyE_3t7t7R**0o#DgR4";
const LOW_STOCK_THRESHOLD = 5;

function RelatedProductsSection({ productId }: { productId: string }) {
  const { data, isLoading } = useRelatedProducts(productId);
  const { theme } = useTheme();
  const { t } = useTranslation();
  const router = useRouter();
  const { pagePad } = useScreenLayout();

  if (isLoading) return <Skeleton width="100%" height={200} />;
  if (!data || data.length === 0) return null;

  return (
    <View style={styles.relatedSection}>
      <Text
        variant="h4"
        style={{
          color: theme.colors.text.primary,
          textAlign: TEXT_START,
          paddingHorizontal: pagePad,
          marginBottom: 14,
        }}
      >
        {t("product.related")}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.relatedScroll, { paddingHorizontal: pagePad }]}
      >
        {data.map((p, i) => (
          <Animated.View
            key={p.id}
            entering={FadeInDown.duration(320).delay(Math.min(i, 6) * 40)}
            style={{ width: 166 }}
          >
            <ProductCard
              product={p}
              onPress={() => router.push(`/(customer)/(shop)/product/${p.id}`)}
            />
          </Animated.View>
        ))}
      </ScrollView>
    </View>
  );
}

const TRUST_ITEMS = [
  { key: "trustFastDelivery", icon: "bicycle-outline" as const },
  { key: "trustOriginal", icon: "ribbon-outline" as const },
  { key: "trustReturns", icon: "arrow-undo-outline" as const },
];

function TrustRow() {
  const { theme } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={[styles.trustRow, { flexDirection: flexRow(IS_RTL) }]}>
      {TRUST_ITEMS.map((item) => (
        <View
          key={item.key}
          style={[
            styles.trustItem,
            {
              backgroundColor: theme.colors.canvas.surface,
              borderColor: theme.colors.border.default,
            },
          ]}
        >
          <View
            style={[
              styles.trustIconCircle,
              { backgroundColor: theme.colors.brand.primaryLight },
            ]}
          >
            <Ionicons name={item.icon} size={17} color={theme.colors.brand.primary} />
          </View>
          <Text
            variant="caption"
            numberOfLines={2}
            style={{
              color: theme.colors.text.secondary,
              textAlign: "center",
              marginTop: 6,
            }}
          >
            {t(`product.${item.key}`)}
          </Text>
        </View>
      ))}
    </View>
  );
}

function VerifiedDetailsSection({ product }: { product: NativeProduct }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const rotate = useSharedValue(0);

  const toggle = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    rotate.value = withTiming(expanded ? 0 : 1, { duration: 220 });
    setExpanded((e) => !e);
  }, [expanded, rotate]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotate.value * 180}deg` }],
  }));

  const rows: Array<[string, string]> = [
    [t("product.code"), product.code || "—"],
    [t("product.barcode"), product.barcode || "—"],
    [t("product.category"), product.categoryName || "—"],
    ...(product.nameEn
      ? ([[t("product.nameEnLabel"), product.nameEn]] as Array<[string, string]>)
      : []),
  ];

  return (
    <View
      style={[
        styles.verifiedCard,
        {
          backgroundColor: theme.colors.canvas.surface,
          borderColor: theme.colors.border.default,
        },
      ]}
    >
      <View style={[styles.verifiedHeader, { flexDirection: flexRow(IS_RTL) }]}>
        <View
          style={[
            styles.verifiedSealWrap,
            { backgroundColor: theme.colors.brand.primaryLight },
          ]}
        >
          <Ionicons
            name="shield-checkmark"
            size={20}
            color={theme.colors.brand.primary}
          />
        </View>
        <View style={{ flex: 1 }}>
          <View style={[styles.verifiedTitleRow, { flexDirection: flexRow(IS_RTL) }]}>
            <Text
              variant="label"
              numberOfLines={1}
              style={{
                flexShrink: 1,
                minWidth: 0,
                color: theme.colors.text.primary,
                textAlign: TEXT_START,
              }}
            >
              {t("product.clinProfileTitle")}
            </Text>
            <View style={{ flexShrink: 0 }}>
              <Badge label={t("product.sealVerified")} variant="success" />
            </View>
          </View>
          <Text
            variant="caption"
            style={{
              color: theme.colors.text.muted,
              textAlign: TEXT_START,
              marginTop: 3,
            }}
          >
            {t("product.clinAttestation")}
          </Text>
        </View>
      </View>

      <Pressable
        onPress={toggle}
        style={[
          styles.verifiedToggle,
          {
            flexDirection: flexRow(IS_RTL),
            borderTopColor: theme.colors.border.default,
          },
        ]}
        accessibilityRole="button"
      >
        <Text
          variant="caption"
          style={{ color: theme.colors.brand.primary, fontWeight: "700" }}
        >
          {expanded ? t("product.clinCollapse") : t("product.clinExpandAll")}
        </Text>
        <Animated.View style={chevronStyle}>
          <Ionicons
            name="chevron-down"
            size={16}
            color={theme.colors.brand.primary}
          />
        </Animated.View>
      </Pressable>

      {expanded && (
        <Animated.View entering={FadeIn.duration(200)} style={styles.verifiedDetails}>
          <Text
            variant="eyebrow"
            style={{
              color: theme.colors.text.muted,
              textAlign: TEXT_START,
              marginBottom: 8,
            }}
          >
            {t("product.detailsEyebrow")}
          </Text>
          {rows.map(([label, value]) => (
            <View
              key={label}
              style={[
                styles.detailRow,
                {
                  flexDirection: flexRow(IS_RTL),
                  borderTopColor: theme.colors.border.default,
                },
              ]}
            >
              <Text variant="caption" style={{ color: theme.colors.text.muted }}>
                {label}
              </Text>
              <Text
                variant="caption"
                style={{ color: theme.colors.text.primary, fontWeight: "700" }}
              >
                {value}
              </Text>
            </View>
          ))}
        </Animated.View>
      )}
    </View>
  );
}

export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { theme, isDark } = useTheme();
  const lang = i18n.language === "en" ? ("en" as const) : ("ar" as const);

  const { data: product, isLoading, isError } = useProduct(id);
  const [justAdded, setJustAdded] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const { pagePad } = useScreenLayout();

  const pushRecentlyViewed = useRecentlyViewedStore((s) => s.push);
  useEffect(() => {
    if (product)
      pushRecentlyViewed({
        id: product.id,
        name: product.nameAr || product.name,
        price: product.price,
        imageUrl: product.imageUrl,
      });
  }, [product, pushRecentlyViewed]);

  const items = useCartStore((s: CartState) => s.items);
  const totalCartCount = useCartStore((s: CartState) => s.itemCount());
  const addItem = useCartStore((s: CartState) => s.addItem);
  const updateQuantity = useCartStore((s: CartState) => s.updateQty);
  const removeItem = useCartStore((s: CartState) => s.removeItem);

  const cartItem = useMemo(
    () => items.find((i: CartItem) => i.productId === id),
    [items, id],
  );
  const qty = cartItem ? cartItem.quantity : 0;

  const wishlistItems = useWishlistStore((s: WishlistState) => s.items);
  const toggleWishlist = useWishlistStore((s: WishlistState) => s.toggle);
  const liked = wishlistItems.some((p: NativeProduct) => p.id === id);

  const handleAdd = useCallback(() => {
    if (!product) return;
    if (Platform.OS !== "web")
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );
    addItem(product, 1);
    setJustAdded(true);
  }, [product, addItem]);

  useEffect(() => {
    if (!justAdded) return;
    const timer = setTimeout(() => setJustAdded(false), 900);
    return () => clearTimeout(timer);
  }, [justAdded]);

  const handleIncrement = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    updateQuantity(id, qty + 1);
  }, [updateQuantity, id, qty]);

  const handleDecrement = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    if (qty > 1) updateQuantity(id, qty - 1);
    else removeItem(id);
  }, [updateQuantity, removeItem, id, qty]);

  if (isLoading) {
    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: theme.colors.canvas.background,
            paddingTop: Math.max(insets.top, 12) + 8,
          },
        ]}
      >
        <StatusBar style={isDark ? "light" : "dark"} />
        <View style={styles.navBar}>
          <Pressable
            onPress={() => router.back()}
            style={[
              styles.surfaceCircleBtn,
              {
                backgroundColor: theme.colors.canvas.surface,
                borderColor: theme.colors.border.default,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
          >
            <Ionicons
              name={BACK_CHEVRON}
              size={20}
              color={theme.colors.text.primary}
            />
          </Pressable>
        </View>
        <Skeleton width="100%" height={280} />
        <View style={{ padding: 20, gap: 12 }}>
          <Skeleton width="40%" height={16} />
          <Skeleton width="80%" height={26} />
          <Skeleton width="35%" height={24} />
        </View>
      </View>
    );
  }

  if (isError || !product) {
    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: theme.colors.canvas.background,
            paddingTop: Math.max(insets.top, 12) + 8,
          },
        ]}
      >
        <StatusBar style={isDark ? "light" : "dark"} />
        <View style={styles.navBar}>
          <Pressable
            onPress={() => router.back()}
            style={[
              styles.surfaceCircleBtn,
              {
                backgroundColor: theme.colors.canvas.surface,
                borderColor: theme.colors.border.default,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
          >
            <Ionicons
              name={BACK_CHEVRON}
              size={20}
              color={theme.colors.text.primary}
            />
          </Pressable>
        </View>
        <EmptyState
          illustrationName="empty"
          title={t("product.notFound")}
          action={{ label: t("common.back"), onPress: () => router.back() }}
        />
      </View>
    );
  }

  const name =
    (i18n.language === "en"
      ? product.nameEn || product.nameAr || product.name
      : product.nameAr || product.nameEn || product.name) ?? "";
  const categoryName =
    (i18n.language === "en"
      ? product.categoryNameEn || product.categoryName
      : product.categoryName) ?? "";
  const hasDiscount =
    product.hasActivePromotion && product.basePrice > product.price;
  const isLowStock =
    product.inStock && product.stock > 0 && product.stock <= LOW_STOCK_THRESHOLD;
  const topBadge: { label: string; variant: "error" | "primary" | "info" } | null =
    hasDiscount && product.discountPercent
      ? { label: `-${product.discountPercent}%`, variant: "error" }
      : product.isBestseller
      ? { label: t("product.bestseller", "Bestseller"), variant: "primary" }
      : product.isNew
      ? { label: t("product.new"), variant: "info" }
      : null;

  const validImgUri = safeUri(product.imageUrl);
  const topInsetOffset = Math.max(insets.top, 12) + 8;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.canvas.background },
      ]}
    >
      <StatusBar style={isDark ? "light" : "dark"} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 132 }}
      >
        {/* Editorial Hero Image Well */}
        <View
          style={[
            styles.heroWrap,
            {
              backgroundColor: theme.colors.canvas.surfaceMuted,
              borderBottomColor: theme.colors.border.default,
              paddingTop: topInsetOffset + 48,
            },
          ]}
        >
          <View
            style={[
              styles.navBarAbs,
              { top: topInsetOffset, flexDirection: flexRow(IS_RTL) },
            ]}
          >
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
              style={[
                styles.surfaceCircleBtn,
                {
                  backgroundColor: theme.colors.canvas.surface,
                  borderColor: theme.colors.border.default,
                },
                theme.shadows[1],
              ]}
            >
              <Ionicons
                name={BACK_CHEVRON}
                size={20}
                color={theme.colors.text.primary}
              />
            </Pressable>

            <View style={[styles.rightNavActions, { flexDirection: flexRow(IS_RTL) }]}>
              <Pressable
                onPress={() => toggleWishlist(product)}
                accessibilityRole="button"
                accessibilityLabel={t("product.wishlist", "Wishlist")}
                style={[
                  styles.surfaceCircleBtn,
                  {
                    backgroundColor: theme.colors.canvas.surface,
                    borderColor: liked
                      ? `${theme.colors.status.error}45`
                      : theme.colors.border.default,
                  },
                  theme.shadows[1],
                ]}
              >
                <Ionicons
                  name={liked ? "heart" : "heart-outline"}
                  size={20}
                  color={
                    liked
                      ? theme.colors.status.error
                      : theme.colors.text.primary
                  }
                />
              </Pressable>

              <Pressable
                onPress={() => router.push("/(customer)/(tabs)/cart")}
                accessibilityRole="button"
                accessibilityLabel={t("tabs.cart", "Cart")}
                style={[
                  styles.surfaceCircleBtn,
                  {
                    backgroundColor: theme.colors.canvas.surface,
                    borderColor: theme.colors.border.default,
                  },
                  theme.shadows[1],
                ]}
              >
                <Ionicons
                  name="bag-outline"
                  size={20}
                  color={theme.colors.text.primary}
                />
                {totalCartCount > 0 && (
                  <View
                    style={[
                      styles.cartCountBadge,
                      {
                        backgroundColor: theme.colors.brand.primary,
                        borderColor: theme.colors.canvas.surface,
                      },
                    ]}
                  >
                    <Text
                      weight="extrabold"
                      style={{ color: "#FFFFFF", fontSize: 10, lineHeight: 12 }}
                    >
                      {totalCartCount > 9 ? "9+" : totalCartCount}
                    </Text>
                  </View>
                )}
              </Pressable>
            </View>
          </View>

          {topBadge && (
            <View
              style={[
                styles.topBadge,
                { top: topInsetOffset + 52, ...(IS_RTL ? { end: 16 } : { start: 16 }) },
              ]}
            >
              <Badge label={topBadge.label} variant={topBadge.variant} />
            </View>
          )}

          {validImgUri && !imgFailed ? (
            <Image
              source={{ uri: validImgUri }}
              style={styles.heroImg}
              contentFit="contain"
              placeholder={DEFAULT_BLURHASH}
              transition={220}
              onError={() => setImgFailed(true)}
            />
          ) : (
            <View style={[styles.heroImg, styles.center]}>
              <View
                style={[
                  styles.placeholderWell,
                  {
                    backgroundColor: theme.colors.canvas.surface,
                    borderColor: theme.colors.border.subtle,
                  },
                ]}
              >
                <Ionicons
                  name="cube-outline"
                  size={48}
                  color={theme.colors.text.muted}
                />
              </View>
            </View>
          )}
        </View>

        {/* Identity & pricing */}
        <Animated.View
          entering={FadeInDown.duration(360)}
          style={[
            styles.contentBlock,
            {
              backgroundColor: theme.colors.canvas.surface,
              borderBottomColor: theme.colors.border.default,
              paddingHorizontal: pagePad,
            },
          ]}
        >
          {Boolean(categoryName) && (
            <View style={[styles.categoryPillRow, { flexDirection: flexRow(IS_RTL) }]}>
              <View
                style={[
                  styles.categoryPill,
                  {
                    backgroundColor: theme.colors.brand.primaryLight,
                    flexDirection: flexRow(IS_RTL),
                  },
                ]}
              >
                <Ionicons
                  name="checkmark-circle"
                  size={12}
                  color={theme.colors.brand.primary}
                />
                <Text
                  variant="caption"
                  weight="bold"
                  style={{ color: theme.colors.brand.primary }}
                >
                  {categoryName}
                </Text>
              </View>
            </View>
          )}

          <Text
            variant="h2"
            style={{
              color: theme.colors.text.primary,
              textAlign: TEXT_START,
              marginBottom: 10,
              letterSpacing: IS_RTL ? 0 : -0.3,
            }}
          >
            {name}
          </Text>

          {typeof product.ratingAvg === "number" && product.ratingCount ? (
            <View style={[styles.ratingRow, { flexDirection: flexRow(IS_RTL) }]}>
              <Ionicons name="star" size={14} color={theme.colors.status.warning} />
              <Text variant="caption" style={{ color: theme.colors.text.secondary }}>
                {product.ratingAvg.toFixed(1)} ·{" "}
                {t("product.ratingsCount", { count: product.ratingCount })}
              </Text>
            </View>
          ) : null}

          <View style={[styles.priceRow, { flexDirection: flexRow(IS_RTL) }]}>
            <Text
              variant="h2"
              style={{
                color: hasDiscount
                  ? theme.colors.brand.primary
                  : theme.colors.text.primary,
              }}
            >
              {formatPrice(product.price, lang)}
            </Text>
            {hasDiscount && (
              <Text
                variant="body"
                style={{
                  color: theme.colors.text.muted,
                  textDecorationLine: "line-through",
                }}
              >
                {formatPrice(product.basePrice, lang)}
              </Text>
            )}
          </View>

          {isLowStock && (
            <View
              style={[
                styles.lowStockPill,
                {
                  flexDirection: flexRow(IS_RTL),
                  backgroundColor: theme.colors.status.warningBg,
                },
              ]}
            >
              <Ionicons
                name="flame-outline"
                size={13}
                color={theme.colors.status.warning}
              />
              <Text
                variant="caption"
                style={{ color: theme.colors.status.warning, fontWeight: "700" }}
              >
                {t("product.stockCount", { count: product.stock })}
              </Text>
            </View>
          )}
        </Animated.View>

        <View style={[styles.contentPad, { paddingHorizontal: pagePad }]}>
          <TrustRow />
        </View>

        {/* Stock */}
        <View style={[styles.contentPad, { paddingHorizontal: pagePad }]}>
          <View
            style={[
              styles.statusBox,
              {
                flexDirection: flexRow(IS_RTL),
                backgroundColor: product.inStock
                  ? theme.colors.status.successBg
                  : theme.colors.status.errorBg,
                borderColor: product.inStock
                  ? `${theme.colors.status.success}35`
                  : `${theme.colors.status.error}35`,
              },
            ]}
          >
            <Ionicons
              name={product.inStock ? "checkmark-circle" : "close-circle"}
              size={20}
              color={
                product.inStock
                  ? theme.colors.status.success
                  : theme.colors.status.error
              }
            />
            <Text
              variant="label"
              style={{
                color: product.inStock
                  ? theme.colors.status.success
                  : theme.colors.status.error,
              }}
            >
              {product.inStock ? t("product.inStock") : t("product.outOfStock")}
            </Text>
          </View>
        </View>

        <View style={[styles.contentPad, { paddingHorizontal: pagePad }]}>
          <VerifiedDetailsSection product={product} />
        </View>

        <RelatedProductsSection productId={product.id} />
      </ScrollView>

      {/* Sticky purchase bar */}
      <Animated.View
        entering={SlideInDown}
        exiting={SlideOutDown}
        style={[
          styles.stickyBar,
          theme.shadows[3],
          {
            backgroundColor: theme.colors.canvas.surface,
            borderTopColor: theme.colors.border.default,
            paddingBottom: Math.max(insets.bottom, 16),
            paddingHorizontal: pagePad,
          },
        ]}
      >
        {!product.inStock ? (
          <Button
            label={t("product.outOfStock")}
            onPress={() => {}}
            variant="secondary"
            size="lg"
            disabled
            fullWidth
          />
        ) : justAdded ? (
          <Animated.View
            entering={FadeIn.duration(150)}
            style={[
              styles.cartBtn,
              { backgroundColor: theme.colors.status.success },
            ]}
          >
            <Ionicons
              name="checkmark-circle"
              size={20}
              color={theme.colors.text.inverse}
            />
            <Text variant="label" style={{ color: theme.colors.text.inverse }}>
              {t("product.addedToCart")}
            </Text>
          </Animated.View>
        ) : qty === 0 ? (
          <Button
            label={t("product.addWithPrice", {
              price: formatPrice(product.price, lang),
            })}
            onPress={handleAdd}
            size="lg"
            tone="solid"
            fullWidth
            icon="cart-outline"
          />
        ) : (
          <View style={[styles.inCartDockRow, { flexDirection: flexRow(IS_RTL) }]}>
            <View
              style={[
                styles.stepperWrap,
                {
                  flexDirection: flexRow(IS_RTL),
                  backgroundColor: theme.colors.canvas.surfaceMuted,
                  borderColor: theme.colors.border.default,
                },
              ]}
            >
              <Pressable
                onPress={handleDecrement}
                style={styles.stepBtn}
                accessibilityRole="button"
                accessibilityLabel={
                  qty === 1
                    ? t("product.remove", "Remove")
                    : t("product.decrease", "Decrease quantity")
                }
              >
                <Ionicons
                  name={qty === 1 ? "trash-outline" : "remove"}
                  size={20}
                  color={
                    qty === 1
                      ? theme.colors.status.error
                      : theme.colors.text.primary
                  }
                />
              </Pressable>
              <View style={styles.qtyBox}>
                <Text variant="h4" style={{ color: theme.colors.text.primary }}>
                  {qty}
                </Text>
              </View>
              <Pressable
                onPress={handleIncrement}
                style={styles.stepBtn}
                accessibilityRole="button"
                accessibilityLabel={t("product.increase", "Increase quantity")}
              >
                <Ionicons
                  name="add"
                  size={20}
                  color={theme.colors.brand.primary}
                />
              </Pressable>
            </View>

            <Pressable
              onPress={() => router.push("/(customer)/(tabs)/cart")}
              accessibilityRole="button"
              accessibilityLabel={t("tabs.cart", "View Cart")}
              style={[
                styles.viewCartCta,
                {
                  backgroundColor: theme.colors.brand.primary,
                  flexDirection: flexRow(IS_RTL),
                },
              ]}
            >
              <Ionicons name="bag-check-outline" size={18} color="#FFFFFF" />
              <Text variant="label" style={{ color: "#FFFFFF" }}>
                {t("tabs.cart", "Cart")} ·{" "}
                {formatPrice(product.price * qty, lang)}
              </Text>
              <Ionicons name={FORWARD_CHEVRON} size={16} color="#FFFFFF" />
            </Pressable>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  navBar: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: flexRow(IS_RTL),
  },
  navBarAbs: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 10,
    justifyContent: "space-between",
    alignItems: "center",
  },
  rightNavActions: {
    alignItems: "center",
    gap: 8,
  },
  surfaceCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  cartCountBadge: {
    position: "absolute",
    top: -3,
    end: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  topBadge: { position: "absolute", zIndex: 10 },
  heroWrap: {
    width: "100%",
    height: 320,
    paddingBottom: 20,
    borderBottomWidth: 1,
    overflow: "hidden",
  },
  heroImg: { width: "100%", height: "100%" },
  placeholderWell: {
    width: 96,
    height: 96,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  center: { alignItems: "center", justifyContent: "center" },
  contentBlock: {
    paddingVertical: 20,
    borderBottomWidth: 1,
    marginBottom: 16,
  },
  categoryPillRow: {
    marginBottom: 8,
  },
  categoryPill: {
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
  },
  contentPad: { paddingHorizontal: 20, paddingBottom: 14 },
  ratingRow: { alignItems: "center", gap: 6, marginBottom: 10 },
  priceRow: { alignItems: "baseline", gap: 10 },
  lowStockPill: {
    alignSelf: "flex-start",
    alignItems: "center",
    gap: 5,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  trustRow: { gap: 10 },
  trustItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 1,
  },
  trustIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  statusBox: {
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  verifiedCard: { borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  verifiedHeader: { alignItems: "flex-start", gap: 12, padding: 16 },
  verifiedSealWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  verifiedTitleRow: { alignItems: "center", gap: 8 },
  verifiedToggle: {
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderTopWidth: 1,
    paddingVertical: 12,
  },
  verifiedDetails: { paddingHorizontal: 16, paddingBottom: 14 },
  detailRow: {
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    paddingVertical: 9,
  },
  relatedSection: { paddingVertical: 18 },
  relatedScroll: { paddingHorizontal: 20, gap: 12 },
  stickyBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  cartBtn: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    borderRadius: 14,
    gap: 8,
  },
  inCartDockRow: {
    alignItems: "center",
    gap: 10,
  },
  stepperWrap: {
    alignItems: "center",
    justifyContent: "space-between",
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 4,
    minWidth: 128,
  },
  stepBtn: {
    width: 40,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  qtyBox: {
    minWidth: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  viewCartCta: {
    flex: 1,
    height: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    gap: 8,
  },
});
