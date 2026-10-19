import React, { useCallback, useState } from "react";
import { View, StyleSheet, FlatList, Pressable, Platform, ScrollView } from "react-native";
import { Image } from "expo-image";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn, FadeOut, Layout, SlideInDown } from "react-native-reanimated";

import { Text, Button, useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { isRtl, flexRow, textAlignStart, FORWARD_ARROW } from "@/utils/layout";
import { formatPrice, fmtN, safeUri } from "@/utils/format";
import { useMerchantConfig } from "@/config/merchantConfig";

import { useCartStore, selectPricing, type CartItem } from "@/stores/cart";
import { useCartStateMachine, type ConflictItem } from "@/features/cart/hooks/useCartStateMachine";
import { FREE_DELIVERY_THRESHOLD } from "@/features/delivery/constants";

const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);
const DEFAULT_BLURHASH = "L6PZfSi_.AyE_3t7t7R**0o#DgR4";

function PremiumCartItem({
  item,
  conflict,
  theme,
}: {
  item: CartItem;
  conflict?: ConflictItem;
  theme: NativeTheme;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? ("en" as const) : ("ar" as const);
  const updateQty = useCartStore((s) => s.updateQty);
  const removeItem = useCartStore((s) => s.removeItem);
  const router = useRouter();
  const [imgFailed, setImgFailed] = useState(false);

  const handleIncrement = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    if (item.quantity >= item.product.stock) return;
    updateQty(item.productId, item.quantity + 1);
  }, [item, updateQty]);

  const handleDecrement = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    if (item.quantity > 1) {
      updateQty(item.productId, item.quantity - 1);
    } else {
      removeItem(item.productId);
    }
  }, [item, updateQty, removeItem]);

  const name =
    (lang === "en"
      ? item.product.nameEn || item.product.nameAr || item.product.name
      : item.product.nameAr || item.product.nameEn || item.product.name) ?? "";
  const hasDiscount =
    item.product.hasActivePromotion && item.product.basePrice > item.product.price;
  const isOutOfStock =
    conflict?.type === "unavailable" ||
    (conflict?.type === "stock" && conflict.serverStock === 0);
  const validImg = safeUri(item.product.imageUrl);
  const lineTotal = item.product.price * item.quantity;

  return (
    <Animated.View
      layout={Layout.springify()}
      entering={FadeIn}
      exiting={FadeOut.duration(200)}
      style={[
        styles.itemCard,
        theme.shadows[1],
        {
          backgroundColor: theme.colors.canvas.surface,
          borderColor: conflict
            ? theme.colors.status.error
            : theme.colors.border.default,
        },
      ]}
    >
      <Pressable
        onPress={() => router.push(`/(customer)/(shop)/product/${item.productId}`)}
        style={[styles.itemContent, { flexDirection: flexRow(IS_RTL) }]}
      >
        <View
          style={[
            styles.itemImageWrap,
            {
              backgroundColor: theme.colors.canvas.surfaceMuted,
              borderColor: theme.colors.border.subtle,
            },
          ]}
        >
          {validImg && !imgFailed ? (
            <Image
              source={{ uri: validImg }}
              style={styles.itemImage}
              placeholder={DEFAULT_BLURHASH}
              contentFit="contain"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <Ionicons
              name="cube-outline"
              size={28}
              color={theme.colors.text.muted}
            />
          )}
        </View>

        <View style={styles.itemDetails}>
          <Text
            variant="body"
            weight="bold"
            numberOfLines={2}
            style={{ color: theme.colors.text.primary, textAlign: TEXT_START }}
          >
            {name}
          </Text>

          <View style={[styles.itemPriceRow, { flexDirection: flexRow(IS_RTL) }]}>
            <Text variant="h5" style={{ color: theme.colors.text.primary }}>
              {formatPrice(item.product.price, lang)}
            </Text>
            {hasDiscount && (
              <Text
                variant="caption"
                style={{
                  color: theme.colors.text.muted,
                  textDecorationLine: "line-through",
                  marginHorizontal: 8,
                }}
              >
                {formatPrice(item.product.basePrice, lang)}
              </Text>
            )}
          </View>

          {conflict && (
            <View
              style={[
                styles.conflictBox,
                {
                  backgroundColor: theme.colors.status.errorBg,
                  flexDirection: flexRow(IS_RTL),
                },
              ]}
            >
              <Ionicons
                name="warning"
                size={14}
                color={theme.colors.status.error}
              />
              <Text
                variant="caption"
                weight="bold"
                style={{ color: theme.colors.status.error }}
              >
                {conflict.type === "unavailable"
                  ? t("cart.itemUnavailable", "Item no longer available")
                  : conflict.type === "stock"
                  ? t("cart.onlyStockLeft", {
                      count: conflict.serverStock,
                      defaultValue: `Only ${conflict.serverStock} left`,
                    })
                  : t("cart.priceChanged", "Price updated")}
              </Text>
            </View>
          )}
        </View>
      </Pressable>

      <View
        style={[
          styles.itemFooter,
          {
            flexDirection: flexRow(IS_RTL),
            borderTopColor: theme.colors.border.subtle,
            backgroundColor: theme.colors.canvas.surface,
          },
        ]}
      >
        {isOutOfStock ? (
          <Pressable
            onPress={() => removeItem(item.productId)}
            style={styles.removeBtnText}
            accessibilityRole="button"
            accessibilityLabel={t("common.remove", "Remove")}
          >
            <Text
              variant="body"
              weight="bold"
              style={{ color: theme.colors.status.error }}
            >
              {t("common.remove", "Remove")}
            </Text>
          </Pressable>
        ) : (
          <>
            <View
              style={[
                styles.qtyControl,
                {
                  flexDirection: flexRow(IS_RTL),
                  backgroundColor: theme.colors.brand.primaryLight,
                  borderColor: `${theme.colors.brand.primary}45`,
                },
              ]}
            >
              <Pressable
                onPress={handleDecrement}
                style={styles.qtyBtn}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={
                  item.quantity === 1
                    ? t("product.remove", "Remove")
                    : t("product.decrease", "Decrease quantity")
                }
              >
                <Ionicons
                  name={item.quantity === 1 ? "trash-outline" : "remove"}
                  size={16}
                  color={
                    item.quantity === 1
                      ? theme.colors.status.error
                      : theme.colors.brand.primary
                  }
                />
              </Pressable>
              <Text
                variant="body"
                weight="bold"
                style={{
                  color: theme.colors.text.primary,
                  minWidth: 28,
                  textAlign: "center",
                }}
              >
                {fmtN(item.quantity)}
              </Text>
              <Pressable
                onPress={handleIncrement}
                style={styles.qtyBtn}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t("product.increase", "Increase quantity")}
              >
                <Ionicons
                  name="add"
                  size={16}
                  color={
                    item.quantity >= item.product.stock
                      ? theme.colors.text.disabled
                      : theme.colors.brand.primary
                  }
                />
              </Pressable>
            </View>

            <View style={{ alignItems: IS_RTL ? "flex-start" : "flex-end" }}>
              <Text variant="caption" style={{ color: theme.colors.text.muted }}>
                {t("cart.subtotal", "Subtotal")}
              </Text>
              <Text
                variant="body"
                weight="bold"
                style={{ color: theme.colors.text.primary }}
              >
                {formatPrice(lineTotal, lang)}
              </Text>
            </View>
          </>
        )}
      </View>
    </Animated.View>
  );
}

export default function CartScreen() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? ("en" as const) : ("ar" as const);
  const { theme, isDark } = useTheme();
  const { currency } = useMerchantConfig();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const items = useCartStore((s) => s.items);
  const itemCount = useCartStore((s) => s.itemCount());
  const pricing = useCartStore(selectPricing);
  const cartState = useCartStateMachine();
  const clearCart = useCartStore((s) => s.clearCart);

  const isCartEmpty = items.length === 0;
  const freeThreshold =
    currency.freeDeliveryThreshold > 0
      ? currency.freeDeliveryThreshold
      : FREE_DELIVERY_THRESHOLD;

  const header = (
    <View
      style={[
        styles.header,
        {
          paddingTop: Math.max(insets.top, 10) + 6,
          backgroundColor: theme.colors.canvas.surface,
          borderBottomColor: theme.colors.border.default,
          flexDirection: flexRow(IS_RTL),
        },
      ]}
    >
      <View style={[styles.headerTitleRow, { flexDirection: flexRow(IS_RTL) }]}>
        <View
          style={[
            styles.headerIcon,
            { backgroundColor: theme.colors.brand.primaryLight },
          ]}
        >
          <Ionicons
            name="basket-outline"
            size={22}
            color={theme.colors.brand.primary}
          />
        </View>
        <View>
          <Text
            variant="caption"
            weight="bold"
            style={{ color: theme.colors.brand.primary, textAlign: TEXT_START }}
          >
            {t("cart.basketEyebrow")}
          </Text>
          <Text
            variant="h3"
            style={{ color: theme.colors.text.primary, textAlign: TEXT_START }}
          >
            {t("cart.title", "My Basket")}
          </Text>
        </View>
      </View>
      {isCartEmpty ? (
        <View
          style={[
            styles.countChip,
            { backgroundColor: theme.colors.canvas.surfaceMuted },
          ]}
        >
          <Text
            variant="caption"
            weight="bold"
            style={{ color: theme.colors.text.secondary }}
          >
            0
          </Text>
        </View>
      ) : (
        <View style={[styles.headerRightCluster, { flexDirection: flexRow(IS_RTL) }]}>
          <View
            style={[
              styles.countChip,
              { backgroundColor: theme.colors.brand.primaryLight },
            ]}
          >
            <Text
              variant="caption"
              weight="bold"
              style={{ color: theme.colors.brand.primary }}
            >
              {fmtN(itemCount)}
            </Text>
          </View>
          <Pressable
            onPress={clearCart}
            accessibilityRole="button"
            accessibilityLabel={t("common.clear", "Clear")}
            style={[
              styles.clearChip,
              { borderColor: theme.colors.border.default },
            ]}
          >
            <Text
              variant="caption"
              weight="bold"
              style={{ color: theme.colors.text.secondary }}
            >
              {t("common.clear", "Clear")}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  if (isCartEmpty) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: theme.colors.canvas.background },
        ]}
      >
        <StatusBar style={isDark ? "light" : "dark"} />
        {header}
        <ScrollView
          contentContainerStyle={[
            styles.emptyContent,
            { paddingBottom: insets.bottom + 100 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.emptyHero,
              {
                backgroundColor: theme.colors.canvas.surface,
                borderColor: theme.colors.border.default,
              },
            ]}
          >
            <View
              style={[
                styles.emptyIconWell,
                { backgroundColor: theme.colors.brand.primaryLight },
              ]}
            >
              <Ionicons
                name="basket-outline"
                size={32}
                color={theme.colors.brand.primary}
              />
              <View
                style={[
                  styles.emptyIconSpark,
                  { backgroundColor: theme.colors.brand.primary },
                ]}
              >
                <Ionicons name="add" size={13} color="#fff" />
              </View>
            </View>
            <Text
              variant="h3"
              style={[styles.emptyTitle, { color: theme.colors.text.primary }]}
            >
              {t("cart.emptyTitle", "Your basket is empty")}
            </Text>
            <Text
              variant="body"
              style={[styles.emptyBody, { color: theme.colors.text.secondary }]}
            >
              {t("cart.emptySubtitle", "You haven't added anything yet.")}
            </Text>
            <Pressable
              onPress={() => router.push("/(customer)/(tabs)/products")}
              accessibilityRole="button"
              style={[
                styles.emptyPrimary,
                {
                  backgroundColor: theme.colors.brand.primary,
                  flexDirection: flexRow(IS_RTL),
                },
              ]}
            >
              <Text variant="body" weight="bold" style={{ color: "#fff" }}>
                {t("common.startShopping", "Start Shopping")}
              </Text>
              <Ionicons name={FORWARD_ARROW} size={18} color="#fff" />
            </Pressable>
          </View>
          <Text
            variant="body"
            weight="bold"
            style={[
              styles.emptySectionTitle,
              { color: theme.colors.text.primary, textAlign: TEXT_START },
            ]}
          >
            {t("cart.whereToStart")}
          </Text>
          <Pressable
            onPress={() => router.push("/(customer)/(tabs)/products")}
            accessibilityRole="button"
            style={[
              styles.emptyShortcut,
              {
                backgroundColor: theme.colors.canvas.surface,
                borderColor: theme.colors.border.default,
                flexDirection: flexRow(IS_RTL),
              },
            ]}
          >
            <View
              style={[
                styles.shortcutIcon,
                { backgroundColor: theme.colors.brand.primaryLight },
              ]}
            >
              <Ionicons
                name="grid-outline"
                size={19}
                color={theme.colors.brand.primary}
              />
            </View>
            <Text
              variant="body"
              weight="bold"
              style={[
                styles.shortcutLabel,
                { color: theme.colors.text.primary, textAlign: TEXT_START },
              ]}
            >
              {t("products.sectionTitle")}
            </Text>
            <Ionicons
              name={FORWARD_ARROW}
              size={18}
              color={theme.colors.text.muted}
            />
          </Pressable>
          <Pressable
            onPress={() => router.push("/(customer)/(shop)/search")}
            accessibilityRole="button"
            style={[
              styles.emptyShortcut,
              {
                backgroundColor: theme.colors.canvas.surface,
                borderColor: theme.colors.border.default,
                flexDirection: flexRow(IS_RTL),
              },
            ]}
          >
            <View
              style={[
                styles.shortcutIcon,
                { backgroundColor: theme.colors.brand.primaryLight },
              ]}
            >
              <Ionicons
                name="search-outline"
                size={19}
                color={theme.colors.brand.primary}
              />
            </View>
            <Text
              variant="body"
              weight="bold"
              style={[
                styles.shortcutLabel,
                { color: theme.colors.text.primary, textAlign: TEXT_START },
              ]}
            >
              {t("cart.searchProducts")}
            </Text>
            <Ionicons
              name={FORWARD_ARROW}
              size={18}
              color={theme.colors.text.muted}
            />
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  const amountToFreeDelivery = freeThreshold - pricing.subtotal;
  const progressPercent = Math.min(
    100,
    Math.max(0, (pricing.subtotal / freeThreshold) * 100),
  );

  const hasBlockingConflict = cartState.conflicts.some(
    (c) =>
      c.type === "unavailable" || (c.type === "stock" && c.serverStock === 0),
  );

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.canvas.background },
      ]}
    >
      <StatusBar style={isDark ? "light" : "dark"} />
      {header}

      <FlatList
        data={items}
        keyExtractor={(item) => item.productId}
        contentContainerStyle={{ padding: 16, paddingBottom: 164 }}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <Animated.View
            entering={SlideInDown}
            style={[
              styles.deliveryProgressCard,
              theme.shadows[1],
              {
                backgroundColor: theme.colors.canvas.surface,
                borderColor: theme.colors.border.default,
              },
            ]}
          >
            <View
              style={[styles.progressHeader, { flexDirection: flexRow(IS_RTL) }]}
            >
              <View
                style={[
                  styles.progressIconCircle,
                  {
                    backgroundColor:
                      progressPercent === 100
                        ? theme.colors.status.successBg
                        : theme.colors.brand.primaryLight,
                  },
                ]}
              >
                <Ionicons
                  name={
                    progressPercent === 100
                      ? "checkmark-circle"
                      : "bicycle-outline"
                  }
                  size={20}
                  color={
                    progressPercent === 100
                      ? theme.colors.status.success
                      : theme.colors.brand.primary
                  }
                />
              </View>
              <View style={{ flex: 1, paddingHorizontal: 10 }}>
                <Text
                  variant="body-sm"
                  weight="bold"
                  style={{
                    color: theme.colors.text.primary,
                    textAlign: TEXT_START,
                  }}
                >
                  {amountToFreeDelivery > 0
                    ? t("cart.addForFreeDelivery", {
                        amount: formatPrice(amountToFreeDelivery, lang),
                        defaultValue: `Add ${formatPrice(
                          amountToFreeDelivery,
                          lang,
                        )} for FREE delivery`,
                      })
                    : t("cart.freeDeliveryUnlocked", "Free Delivery Unlocked!")}
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.progressBar,
                { backgroundColor: theme.colors.canvas.surfaceMuted },
              ]}
            >
              <Animated.View
                style={[
                  styles.progressFill,
                  {
                    width: `${progressPercent}%`,
                    backgroundColor:
                      progressPercent === 100
                        ? theme.colors.status.success
                        : theme.colors.brand.primary,
                  },
                ]}
              />
            </View>
          </Animated.View>
        }
        renderItem={({ item }) => {
          const conflict = cartState.conflicts.find(
            (c) => c.productId === item.productId,
          );
          return (
            <PremiumCartItem item={item} conflict={conflict} theme={theme} />
          );
        }}
      />

      <Animated.View
        entering={SlideInDown.duration(360)}
        style={[
          styles.checkoutDock,
          theme.shadows[3],
          {
            backgroundColor: theme.colors.canvas.surface,
            borderTopColor: theme.colors.border.default,
            paddingBottom: Platform.OS === "ios" ? 28 : 18,
          },
        ]}
      >
        <View style={styles.dockSummary}>
          <Text variant="caption" style={{ color: theme.colors.text.secondary }}>
            {t("cart.total", "Total")}
          </Text>
          <Text variant="h3" style={{ color: theme.colors.text.primary }}>
            {formatPrice(pricing.total, lang)}
          </Text>
        </View>
        <Button
          label={
            hasBlockingConflict
              ? t("cart.resolveConflicts", "Resolve Issues")
              : t("cart.checkout", "Checkout")
          }
          variant={hasBlockingConflict ? "secondary" : "primary"}
          tone="solid"
          onPress={() => {
            if (hasBlockingConflict) {
              Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Warning,
              );
              return;
            }
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            router.push("/(customer)/checkout");
          }}
          style={{ flex: 1 }}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitleRow: { alignItems: "center", gap: 12 },
  headerIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  headerRightCluster: {
    alignItems: "center",
    gap: 8,
  },
  countChip: {
    minWidth: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  clearChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9999,
    borderWidth: 1,
  },
  emptyContent: { paddingHorizontal: 20, paddingTop: 22 },
  emptyHero: {
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 24,
    alignItems: "center",
  },
  emptyIconWell: {
    width: 76,
    height: 76,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  emptyIconSpark: {
    position: "absolute",
    top: -4,
    right: -5,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { textAlign: "center", marginBottom: 8 },
  emptyBody: { textAlign: "center", lineHeight: 23, marginBottom: 22 },
  emptyPrimary: {
    width: "100%",
    minHeight: 52,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  emptySectionTitle: { marginTop: 24, marginBottom: 12 },
  emptyShortcut: {
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    marginBottom: 9,
  },
  shortcutIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  shortcutLabel: { flex: 1 },

  deliveryProgressCard: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
  },
  progressHeader: { alignItems: "center", marginBottom: 10 },
  progressIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  progressBar: { height: 6, borderRadius: 3, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 3 },

  itemCard: {
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 12,
    overflow: "hidden",
  },
  itemContent: { padding: 12, alignItems: "center" },
  itemImageWrap: {
    width: 78,
    height: 78,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 6,
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  itemImage: { width: "100%", height: "100%" },
  itemDetails: { flex: 1, paddingHorizontal: 12, justifyContent: "center" },
  itemPriceRow: { alignItems: "center", marginTop: 4 },
  conflictBox: {
    alignItems: "center",
    padding: 6,
    borderRadius: 6,
    marginTop: 8,
    gap: 4,
  },

  itemFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    paddingHorizontal: 12,
    justifyContent: "space-between",
    alignItems: "center",
  },
  removeBtnText: { paddingVertical: 6, paddingHorizontal: 12 },
  qtyControl: {
    alignItems: "center",
    borderRadius: 18,
    paddingHorizontal: 2,
    height: 36,
    borderWidth: 1,
  },
  qtyBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },

  checkoutDock: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    borderTopWidth: 1,
    flexDirection: flexRow(IS_RTL),
    paddingHorizontal: 20,
    paddingTop: 14,
    alignItems: "center",
    gap: 20,
  },
  dockSummary: { flex: 1 },
});
