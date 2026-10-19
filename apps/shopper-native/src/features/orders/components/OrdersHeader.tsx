/**
 * OrdersHeader — shared editorial header for every Orders-tab state (populated
 * list, loading, error, and empty). Uses theme surface tokens and clean stat
 * cards so it adapts seamlessly to light/dark themes and white-label brands.
 */

import React, { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Text as UIText, useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { theme as legacyTheme } from "@pharmacy/design-tokens";

import { flexRow, isRtl, textAlignStart, BACK_CHEVRON } from "@/utils/layout";
import { useScreenLayout } from "@/utils/responsive";
import type { Order } from "@/stores/orders";

export function OrdersHeader({
  t, insetsTop, orders, showBack, onBack,
}: {
  t:         (key: string, opts?: Record<string, unknown>) => string;
  insetsTop: number;
  orders:    Order[];
  showBack:  boolean;
  onBack:    () => void;
}) {
  const { theme } = useTheme();
  const IS_RTL = isRtl();
  const h = useMemo(() => getHeaderStyles(theme, IS_RTL), [theme, IS_RTL]);
  const total     = orders.length;
  const active    = orders.filter((o) => !["delivered", "cancelled"].includes(o.status)).length;
  const delivered = orders.filter((o) => o.status === "delivered").length;
  const { pagePad } = useScreenLayout();

  return (
    <View
      style={[
        h.header,
        {
          paddingTop: Math.max(insetsTop, 8) + 10,
          paddingHorizontal: pagePad,
        },
      ]}
    >
      {/* Top row — back + icon tile + title block */}
      <View style={[h.topRow, { flexDirection: flexRow(IS_RTL) }]}>
        {showBack ? (
          <Pressable
            onPress={onBack}
            style={h.backBtnTouchable}
            accessibilityRole="button"
            accessibilityLabel={t("common.back", { defaultValue: "Back" })}
            hitSlop={8}>
            {({ pressed }) => (
              <View style={[h.backBtn, pressed && h.backBtnPressed]}>
                <Ionicons name={BACK_CHEVRON} size={18} color={theme.colors.text.primary} />
              </View>
            )}
          </Pressable>
        ) : null}

        <View style={h.iconTile}>
          <Ionicons name="bag-handle-outline" size={22} color={theme.colors.brand.primary} />
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <UIText style={h.eyebrow}>{t("orders.eyebrow")}</UIText>
          <UIText numberOfLines={1} style={h.title}>{t("orders.title")}</UIText>
        </View>
      </View>

      {/* Inline stat band — clean surface stat cards */}
      <View style={[h.statsRow, { flexDirection: flexRow(IS_RTL) }]}>
        <View style={h.statCell}>
          <View style={[h.statIconWell, { backgroundColor: theme.colors.brand.primaryLight }]}>
            <Ionicons name="bag-handle-outline" size={13} color={theme.colors.brand.primary} />
          </View>
          <UIText style={h.statVal}>{total}</UIText>
          <UIText style={h.statLbl} numberOfLines={1}>{t("orders.countOrders", { count: total })}</UIText>
        </View>

        <View style={h.statCell}>
          <View style={[h.statIconWell, { backgroundColor: `${theme.colors.status.warning}1A` }]}>
            <Ionicons name="refresh-outline" size={13} color={theme.colors.status.warning} />
          </View>
          <UIText style={h.statVal}>{active}</UIText>
          <UIText style={h.statLbl} numberOfLines={1}>{t("orders.processing")}</UIText>
        </View>

        <View style={h.statCell}>
          <View style={[h.statIconWell, { backgroundColor: `${theme.colors.status.success}1A` }]}>
            <Ionicons name="checkmark-circle-outline" size={13} color={theme.colors.status.success} />
          </View>
          <UIText style={h.statVal}>{delivered}</UIText>
          <UIText style={h.statLbl} numberOfLines={1}>{t("orders.delivered")}</UIText>
        </View>
      </View>
    </View>
  );
}

function getHeaderStyles(theme: NativeTheme, isRTL: boolean) {
  return StyleSheet.create({
    header: {
      paddingBottom: 16,
      gap: 14,
      backgroundColor: theme.colors.canvas.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border.default,
    },

    topRow: {
      alignItems: "center",
      gap: 12,
    },
    backBtnTouchable: {
      width: 40,
      height: 40,
      borderRadius: 20,
      flexShrink: 0,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.default,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    backBtnPressed: {
      opacity: 0.82,
      transform: [{ scale: 0.96 }],
    },
    eyebrow: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 10,
      lineHeight: 14,
      color: theme.colors.brand.primary,
      letterSpacing: isRTL ? 0 : 0.5,
      textAlign: textAlignStart(isRTL),
      includeFontPadding: false,
    },
    title: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 24,
      lineHeight: 32,
      color: theme.colors.text.primary,
      letterSpacing: isRTL ? 0 : -0.5,
      textAlign: textAlignStart(isRTL),
      includeFontPadding: false,
    },
    iconTile: {
      width: 48,
      height: 48,
      borderRadius: 14,
      backgroundColor: theme.colors.brand.primaryLight,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.default,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },

    statsRow: {
      gap: 10,
    },
    statCell: {
      flex: 1,
      minWidth: 0,
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      paddingVertical: 12,
      paddingHorizontal: 6,
      borderRadius: 14,
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.default,
    },
    statIconWell: {
      width: 28,
      height: 28,
      borderRadius: 9,
      alignItems: "center",
      justifyContent: "center",
    },
    statVal: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 18,
      lineHeight: 24,
      color: theme.colors.text.primary,
      letterSpacing: isRTL ? 0 : -0.3,
      includeFontPadding: false,
    },
    statLbl: {
      fontFamily: legacyTheme.fonts.semibold,
      fontSize: 10,
      lineHeight: 14,
      color: theme.colors.text.secondary,
      textAlign: "center",
      includeFontPadding: false,
    },
  });
}
