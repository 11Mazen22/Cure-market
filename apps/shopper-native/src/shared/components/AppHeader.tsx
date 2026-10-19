/**
 * AppHeader — reusable editorial top bar for non-tab routes.
 *
 * Provides a consistent back button, title, optional right slot, and
 * cart button with live item badge across secondary customer screens.
 */

import React, { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text as UIText, useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { flexRow, isRtl, textAlignStart, BACK_ARROW } from "@/utils/layout";
import { useCartStore } from "@/stores/cart";
import { theme as legacyTheme } from "@pharmacy/design-tokens";

const IS_RTL = isRtl();

export type AppHeaderVariant = "default" | "hero";

export interface AppHeaderProps {
  title?: string;
  showBack?: boolean;
  rightSlot?: React.ReactNode;
  /** "default" = clean editorial surface; "hero" = transparent over imagery. */
  variant?: AppHeaderVariant;
  /** Show the cart icon + count badge on the trailing edge. Default true. */
  showCart?: boolean;
  /** When true, include safe-area top padding. Default true. */
  withInsets?: boolean;
}

export function AppHeader({
  title,
  showBack = false,
  rightSlot,
  variant = "default",
  showCart = true,
  withInsets = true,
}: AppHeaderProps): React.ReactElement {
  const { theme } = useTheme();
  const styles = useMemo(() => getStyles(theme), [theme]);
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const cartCount = useCartStore((s) => s.itemCount());

  const isHero = variant === "hero";
  const fg = isHero ? theme.colors.text.inverse : theme.colors.text.primary;
  const subtle = isHero ? "rgba(255,255,255,0.9)" : theme.colors.text.primary;

  return (
    <View
      style={[
        styles.container,
        { paddingTop: withInsets ? insets.top : 0 },
        isHero ? null : styles.containerDefault,
      ]}
    >
      <View style={styles.row}>
        {showBack ? (
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            style={({ pressed }) => [
              styles.iconBtn,
              !isHero && styles.iconBtnSurface,
              pressed && { opacity: 0.72, transform: [{ scale: 0.96 }] },
            ]}
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
          >
            <Ionicons name={BACK_ARROW} size={20} color={subtle} />
          </Pressable>
        ) : (
          <View style={styles.iconBtn} />
        )}

        {title ? (
          <UIText
            numberOfLines={1}
            style={[
              styles.title,
              { color: fg, fontFamily: legacyTheme.fonts.extrabold },
            ]}
          >
            {title}
          </UIText>
        ) : (
          <View style={{ flex: 1 }} />
        )}

        <View style={styles.rightCluster}>
          {rightSlot}
          {showCart && (
            <Pressable
              onPress={() => router.push("/(customer)/(tabs)/cart")}
              hitSlop={8}
              style={({ pressed }) => [
                styles.iconBtn,
                !isHero && styles.iconBtnSurface,
                pressed && { opacity: 0.72, transform: [{ scale: 0.96 }] },
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                cartCount > 0
                  ? t("common.cartWithCount", { count: cartCount })
                  : t("common.cartLabel")
              }
            >
              <Ionicons name="bag-outline" size={20} color={subtle} />
              {cartCount > 0 && (
                <View
                  style={[
                    styles.badge,
                    {
                      borderColor: isHero
                        ? theme.colors.text.primary
                        : theme.colors.canvas.surface,
                    },
                  ]}
                >
                  <UIText style={styles.badgeText}>
                    {cartCount > 9 ? "9+" : cartCount}
                  </UIText>
                </View>
              )}
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

function getStyles(theme: NativeTheme) {
  return StyleSheet.create({
    container: {
      backgroundColor: "transparent",
    },
    containerDefault: {
      backgroundColor: theme.colors.canvas.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border.default,
    },
    row: {
      flexDirection: flexRow(isRtl()),
      alignItems: "center",
      justifyContent: "space-between",
      height: 56,
      paddingHorizontal: 16,
      gap: 8,
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      position: "relative",
    },
    iconBtnSurface: {
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.subtle,
    },
    title: {
      flex: 1,
      minWidth: 0,
      textAlign: textAlignStart(isRtl()),
      fontSize: 18,
      lineHeight: 24,
      letterSpacing: IS_RTL ? 0 : -0.3,
      marginHorizontal: 4,
    },
    rightCluster: {
      flexDirection: flexRow(isRtl()),
      alignItems: "center",
      gap: 6,
    },
    badge: {
      position: "absolute",
      top: 2,
      ...(IS_RTL ? { end: 2 } : { start: 2 }),
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: 9,
      backgroundColor: theme.colors.brand.primary,
      borderWidth: 2,
      alignItems: "center",
      justifyContent: "center",
    },
    badgeText: {
      color: "#fff",
      fontSize: 10,
      lineHeight: 10,
      fontFamily: legacyTheme.fonts.extrabold,
      includeFontPadding: false,
      textAlign: "center",
      textAlignVertical: "center",
    },
  });
}
