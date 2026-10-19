/**
 * Order Detail — shared helpers, metadata, and sub-components.
 * Extracted from app/order/[id].tsx to keep the screen under 400 lines.
 */
import React, { useMemo } from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Text as UIText, useTheme, type NativeTheme } from "@pharmacy/ui-native";

import { BACK_CHEVRON, textAlignStart, isRtl, valueTextAlign } from "@/utils/layout";
import type { OrderStatus } from "@/stores/orders";
import { getOrderDetailStyles } from "./order-detail.styles";
export { ORDER_STATUS_META, getOrderStatusMeta, buildTimeline } from "../lib/orderDetailJourney";

const TEXT_START = textAlignStart(isRtl());

// ─── Helpers (theme-parameterized) ───────────────────────────────────────────

export function getPaymentMeta(method: string | null, theme: NativeTheme) {
  const map: Record<string, { labelKey: string; icon: React.ComponentProps<typeof Ionicons>["name"]; color: string; bg: string }> = {
    cod: { labelKey: "checkout.methodCodTitle", icon: "cash-outline", color: theme.colors.status.success, bg: `${theme.colors.status.success}1A` },
    online: { labelKey: "checkout.methodOnlineTitle", icon: "card-outline", color: theme.colors.brand.primary, bg: theme.colors.brand.primaryLight },
    vodafone: { labelKey: "checkout.methodVodafoneTitle", icon: "wallet-outline", color: theme.colors.status.error, bg: `${theme.colors.status.error}1A` },
    instapay: { labelKey: "checkout.methodInstapayTitle", icon: "flash-outline", color: theme.colors.brand.accent, bg: theme.colors.brand.primaryLight },
  };
  if (!method) return map.cod;
  return map[method] ?? map.cod;
}

export function getPaymentStatusDisplay(
  status: string,
  theme: NativeTheme,
  method?: string | null,
  orderStatus?: OrderStatus,
): { labelKey: string; color: string; icon: React.ComponentProps<typeof Ionicons>["name"] } {
  // A COD order is not paid merely because pharmacy review approved it.
  // Older transition_order versions marked COD `verified` prematurely.
  if (!method || method === "cod") {
    if (orderStatus === "cancelled") {
      return { labelKey: "orders.paymentStatusNotRequired", color: theme.colors.text.muted, icon: "remove-circle-outline" };
    }
    if (orderStatus === "delivered" && !["verified", "paid"].includes(status)) {
      return { labelKey: "orders.paymentStatusUnconfirmed", color: theme.colors.status.warning, icon: "alert-circle-outline" };
    }
    return orderStatus === "delivered" && ["verified", "paid"].includes(status)
      ? { labelKey: "orders.paymentStatusCollected", color: theme.colors.status.success, icon: "checkmark-circle" }
      : { labelKey: "orders.paymentStatusDueOnDelivery", color: theme.colors.status.warning, icon: "cash-outline" };
  }
  switch (status) {
    case "pending_verification":
      return { labelKey: "orders.paymentStatusPendingVerification", color: theme.colors.status.warning, icon: "hourglass-outline" };
    case "verified":
    case "paid":
      return { labelKey: "orders.paymentStatusVerified", color: theme.colors.status.success, icon: "checkmark-circle" };
    case "failed":
    case "rejected":
      return { labelKey: "orders.paymentStatusFailed", color: theme.colors.status.error, icon: "close-circle-outline" };
    case "pending":
    default:
      return { labelKey: "orders.paymentStatusPending", color: theme.colors.text.muted, icon: "time-outline" };
  }
}

export function formatDate(iso: string, locale: string): string {
  try {
    return new Date(iso).toLocaleDateString(locale === "en" ? "en-US" : "ar-EG", {
      weekday: "long", day: "numeric", month: "long", year: "numeric",
    });
  } catch { return iso; }
}

export function formatTime(iso: string, locale: string): string {
  try {
    return new Date(iso).toLocaleTimeString(locale === "en" ? "en-US" : "ar-EG", {
      hour: "2-digit", minute: "2-digit",
    });
  } catch { return ""; }
}

// ─── Sub-components ───────────────────────────────────────────────────────────

export function DetailSection({
  title, icon, delay = 0, children,
}: {
  title: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  delay?: number;
  children: React.ReactNode;
}): React.ReactElement {
  const { theme } = useTheme();
  const styles = useMemo(() => getOrderDetailStyles(theme), [theme]);
  return (
    <Animated.View entering={FadeInDown.delay(delay).duration(360)} style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconBox}>
          <Ionicons name={icon} size={14} color={theme.colors.brand.primary} />
        </View>
        <UIText variant="card-title" style={[styles.sectionTitle, { textAlign: TEXT_START, flex: 1 }]}>
          {title}
        </UIText>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </Animated.View>
  );
}

export function InfoRow({
  label, value, valueColor,
}: {
  label: string;
  value: string;
  valueColor?: string;
}): React.ReactElement {
  const { theme } = useTheme();
  const styles = useMemo(() => getOrderDetailStyles(theme), [theme]);
  return (
    <View style={styles.infoRow}>
      <UIText variant="body-sm" color="secondary" style={{ textAlign: TEXT_START }}>{label}</UIText>
      {/* Value cell stays LTR — currency totals read canonically in both langs */}
      <UIText
        variant="body-sm"
        weight="bold"
        style={{ color: valueColor ?? theme.colors.text.primary, textAlign: valueTextAlign }}>
        {value}
      </UIText>
    </View>
  );
}

export function HeaderBackButton({ onPress }: { onPress: () => void }): React.ReactElement {
  const { theme } = useTheme();
  const styles = useMemo(() => getOrderDetailStyles(theme), [theme]);
  return (
    <Pressable onPress={onPress} style={styles.backBtn} hitSlop={8} accessibilityRole="button">
      <Ionicons name={BACK_CHEVRON} size={18} color={theme.colors.text.secondary} />
    </Pressable>
  );
}
