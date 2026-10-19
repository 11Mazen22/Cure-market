/**
 * TodayCare — anticipatory care & order activity strip on Home.
 *   • Active order in progress → elevated editorial status card with 5-stage
 *     progress stepper and direct Track / View Details CTA.
 *   • Actionable prescriptions (ready or expiring) → clean status-accented cards.
 *   • All-clear → calm reassurance strip when no active orders or Rx alerts exist.
 *   • Guest → renders nothing so commerce discovery leads immediately.
 */

import React, { memo, useCallback, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Text as UIText, useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { PressableScale } from "@/shared/motion";
import { flexRow, isRtl, textAlignStart } from "@/utils/layout";
import { formatPrice } from "@/utils/format";
import { useAuth } from "@/features/auth";
import { useOrders } from "@/features/orders/hooks/useOrders";
import { mapOrderStatus } from "@/features/orders/lib/statusMap";
import { isOpenOrderStatus } from "@/features/orders/lib/trackingState";
import { usePrescriptions } from "@/features/prescriptions/hooks/usePrescriptions";
import { useTranslation } from "react-i18next";
import { useScreenLayout } from "@/utils/responsive";
import { useMerchantConfig } from "@/config/merchantConfig";
import type { Order } from "@/stores/orders";
import type { Prescription } from "@/stores/prescriptionsStore";

const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);
const FWD = IS_RTL ? "chevron-back" : "chevron-forward";

const PROGRESS_STAGE: Record<string, number> = {
  pending: 0,
  pending_payment: 0,
  confirmed: 0,
  processing: 1,
  preparing: 1,
  payment_approved: 1,
  ready: 2,
  driver_assigned: 2,
  driver_accepted: 2,
  shipped: 3,
  picked_up: 3,
  out_for_delivery: 3,
  delivered: 4,
};

const RX_RANK: Record<string, number> = { ready: 0, expiring: 1 };
const ACTIVE_ORDER = (o: Order) => isOpenOrderStatus(o.status);

export const TodayCare = memo(function TodayCare(): React.ReactElement | null {
  const { user } = useAuth();
  const router = useRouter();
  const { t } = useTranslation();
  const { pagePad } = useScreenLayout();
  const { theme } = useTheme();
  const { features } = useMerchantConfig();
  const prescriptions = usePrescriptions();
  const { data: orders } = useOrders(user?.id);

  const activeOrder = useMemo<Order | undefined>(
    () => (orders ?? []).find(ACTIVE_ORDER),
    [orders],
  );

  const needsYou = useMemo<Prescription[]>(
    () =>
      features.enablePrescriptions
        ? prescriptions
            .filter((p) => p.status === "ready" || p.status === "expiring")
            .sort((a, b) => (RX_RANK[a.status] ?? 9) - (RX_RANK[b.status] ?? 9))
            .slice(0, 3)
        : [],
    [prescriptions, features.enablePrescriptions],
  );

  const openOrder = useCallback(
    (order: Order) => {
      if (
        [
          "driver_assigned",
          "driver_accepted",
          "out_for_delivery",
          "shipped",
          "picked_up",
        ].includes(order.status)
      ) {
        router.push(`/order/track/${order.id}` as never);
      } else {
        router.push({ pathname: "/order/[id]", params: { id: order.id } });
      }
    },
    [router],
  );

  const openRx = useCallback(
    (id: string) => router.push({ pathname: "/prescriptions/[id]", params: { id } }),
    [router],
  );

  // Route to the real prescriptions hub (`/(customer)/prescriptions`) instead of
  // the non-existent `/(customer)/(tabs)/meds` tab route.
  const openPrescriptions = useCallback(
    () => router.push("/(customer)/prescriptions"),
    [router],
  );

  const openShop = useCallback(
    () => router.push("/(customer)/(tabs)/products"),
    [router],
  );

  if (!user) return null;

  const hasContent = Boolean(activeOrder) || needsYou.length > 0;
  const publicName = /\[(?:QA|TEST)\]|^(?:qa|test)(?:\b|[._-])/i.test(user.name ?? "")
    ? ""
    : (user.name ?? "");
  const firstName = publicName.split(" ")[0].trim() || null;

  return (
    <View style={[s.wrap, { paddingHorizontal: pagePad }]}>
      <View style={s.header}>
        <View>
          <UIText
            variant="caption"
            style={{ color: theme.colors.text.muted, textAlign: TEXT_START }}
          >
            {firstName
              ? t("home.todayGreeting", {
                  name: firstName,
                  defaultValue: `مرحباً ${firstName}`,
                })
              : t("home.todayGreetingGeneric")}
          </UIText>
          <UIText
            variant="h4"
            style={{
              color: theme.colors.text.primary,
              textAlign: TEXT_START,
              marginTop: 2,
            }}
          >
            {t("home.todayTitle")}
          </UIText>
        </View>
        {needsYou.length > 0 && (
          <PressableScale
            onPress={openPrescriptions}
            scaleTo={0.96}
            hitSlop={8}
            accessibilityRole="button"
            style={[
              s.viewAll,
              { backgroundColor: theme.colors.brand.primaryLight },
            ]}
          >
            <UIText
              variant="caption"
              weight="bold"
              style={{ color: theme.colors.brand.primary }}
            >
              {t("home.todayViewAll")}
            </UIText>
            <Ionicons name={FWD} size={13} color={theme.colors.brand.primary} />
          </PressableScale>
        )}
      </View>

      {activeOrder && (
        <Animated.View entering={FadeInDown.duration(360)}>
          <OrderNowCard
            order={activeOrder}
            t={t}
            onPress={openOrder}
            theme={theme}
          />
        </Animated.View>
      )}

      {needsYou.map((rx, i) => (
        <Animated.View
          key={rx.id}
          entering={FadeInDown.duration(360).delay(70 * (i + 1))}
        >
          <RxNeedCard rx={rx} onPress={openRx} theme={theme} />
        </Animated.View>
      ))}

      {!hasContent && (
        <Animated.View entering={FadeInDown.duration(360)}>
          <AllGood theme={theme} onShop={openShop} />
        </Animated.View>
      )}
    </View>
  );
});

const OrderNowCard = memo(function OrderNowCard({
  order,
  t,
  onPress,
  theme,
}: {
  order: Order;
  t: ReturnType<typeof useTranslation>["t"];
  onPress: (order: Order) => void;
  theme: NativeTheme;
}) {
  const { i18n } = useTranslation();
  const view = mapOrderStatus(order.status, t);
  const stage = PROGRESS_STAGE[order.status] ?? 0;
  const canTrackOrder = [
    "driver_assigned",
    "driver_accepted",
    "out_for_delivery",
    "shipped",
    "picked_up",
  ].includes(order.status);
  const handle = useCallback(() => onPress(order), [order, onPress]);

  return (
    <PressableScale
      onPress={handle}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={`${t("home.todayOnTheWay")} — ${view.label}`}
      style={[
        hero.card,
        {
          backgroundColor: theme.colors.canvas.surface,
          borderColor: theme.colors.brand.primary,
        },
        theme.shadows[2],
      ]}
    >
      <View style={[hero.topRow, { flexDirection: flexRow(IS_RTL) }]}>
        <View
          style={[
            hero.iconTile,
            { backgroundColor: theme.colors.brand.primaryLight },
          ]}
        >
          <Ionicons
            name={view.icon}
            size={20}
            color={theme.colors.brand.primary}
          />
        </View>
        <View style={{ flex: 1 }}>
          <UIText
            variant="eyebrow"
            style={{
              color: theme.colors.brand.primary,
              textAlign: TEXT_START,
            }}
          >
            {t("home.todayOnTheWay")}
          </UIText>
          <UIText
            variant="card-title"
            numberOfLines={1}
            style={{
              color: theme.colors.text.primary,
              textAlign: TEXT_START,
              marginTop: 2,
            }}
          >
            {view.label}
          </UIText>
        </View>
        <View
          style={[
            hero.ctaChip,
            { backgroundColor: theme.colors.brand.primary },
          ]}
        >
          <UIText variant="caption" weight="bold" style={{ color: "#fff" }}>
            {canTrackOrder ? t("home.todayTrack") : t("orders.viewDetails")}
          </UIText>
          <Ionicons name={FWD} size={12} color="#fff" />
        </View>
      </View>

      <View style={[hero.progressRow, { flexDirection: flexRow(IS_RTL) }]}>
        {[0, 1, 2, 3, 4].map((i) => (
          <React.Fragment key={i}>
            <View
              style={[
                hero.dot,
                {
                  backgroundColor:
                    i <= stage
                      ? theme.colors.brand.primary
                      : theme.colors.border.default,
                },
              ]}
            />
            {i < 4 && (
              <View
                style={[
                  hero.dotLine,
                  {
                    backgroundColor:
                      i < stage
                        ? theme.colors.brand.primary
                        : theme.colors.border.subtle,
                  },
                ]}
              />
            )}
          </React.Fragment>
        ))}
      </View>

      <View
        style={[
          hero.footRow,
          {
            flexDirection: flexRow(IS_RTL),
            borderTopColor: theme.colors.border.subtle,
          },
        ]}
      >
        <UIText variant="caption" style={{ color: theme.colors.text.secondary }}>
          {t("home.todayItems", { count: order.items.length })}
        </UIText>
        <UIText
          variant="body"
          weight="black"
          style={{
            color: theme.colors.text.primary,
            writingDirection: "ltr",
          }}
        >
          {formatPrice(order.total, i18n.language === "en" ? "en" : "ar")}
        </UIText>
      </View>
    </PressableScale>
  );
});

const RxNeedCard = memo(function RxNeedCard({
  rx,
  onPress,
  theme,
}: {
  rx: Prescription;
  onPress: (id: string) => void;
  theme: NativeTheme;
}) {
  const { t } = useTranslation();
  const ready = rx.status === "ready";
  const fg = ready ? theme.colors.status.success : theme.colors.status.warning;
  const bg = ready ? theme.colors.status.successBg : theme.colors.status.warningBg;
  const handle = useCallback(() => onPress(rx.id), [rx.id, onPress]);
  return (
    <PressableScale
      onPress={handle}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={`${rx.name} — ${
        ready ? t("home.todayReady") : t("home.todayNeedsRefill")
      }`}
      style={[
        s.card,
        {
          backgroundColor: theme.colors.canvas.surface,
          borderColor: theme.colors.border.default,
          borderStartWidth: 3,
          borderStartColor: fg,
        },
        theme.shadows[1],
      ]}
    >
      <View style={[s.iconTile, { backgroundColor: bg }]}>
        <Ionicons
          name={ready ? "checkmark-circle" : "medkit"}
          size={22}
          color={fg}
        />
      </View>
      <View style={s.cardBody}>
        <UIText
          variant="card-title"
          numberOfLines={1}
          style={{ color: theme.colors.text.primary, textAlign: TEXT_START }}
        >
          {rx.name}
        </UIText>
        <View style={s.metaRow}>
          <View style={[s.pill, { backgroundColor: bg }]}>
            <UIText weight="bold" style={[styles.pillText, { color: fg }]}>
              {ready ? t("home.todayReady") : t("home.todayNeedsRefill")}
            </UIText>
          </View>
          <UIText
            variant="caption"
            numberOfLines={1}
            style={{ color: theme.colors.text.muted, textAlign: TEXT_START }}
          >
            {rx.dose}
          </UIText>
        </View>
      </View>
      <View style={s.cta}>
        <UIText
          variant="caption"
          weight="bold"
          style={{ color: theme.colors.brand.primary }}
        >
          {ready ? t("home.todayView") : t("home.todayRefill")}
        </UIText>
        <Ionicons name={FWD} size={14} color={theme.colors.brand.primary} />
      </View>
    </PressableScale>
  );
});

const AllGood = memo(function AllGood({
  theme,
  onShop,
}: {
  theme: NativeTheme;
  onShop: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View
      style={[
        s.allGoodCard,
        {
          backgroundColor: theme.colors.canvas.surface,
          borderColor: theme.colors.border.default,
        },
        theme.shadows[1],
      ]}
    >
      <View style={[s.allGoodRow, { flexDirection: flexRow(IS_RTL) }]}>
        <View
          style={[
            s.iconTile,
            s.allGoodTile,
            { backgroundColor: theme.colors.brand.primaryLight },
          ]}
        >
          <Ionicons
            name="shield-checkmark"
            size={22}
            color={theme.colors.brand.primary}
          />
        </View>
        <View style={s.cardBody}>
          <UIText
            variant="card-title"
            numberOfLines={1}
            style={{ color: theme.colors.text.primary, textAlign: TEXT_START }}
          >
            {t("home.todayAllGood")}
          </UIText>
          <UIText
            variant="caption"
            numberOfLines={2}
            style={{ color: theme.colors.text.secondary, textAlign: TEXT_START }}
          >
            {t("home.todayAllGoodSub")}
          </UIText>
        </View>
        <PressableScale
          onPress={onShop}
          scaleTo={0.97}
          accessibilityRole="button"
          style={[
            s.allGoodCta,
            {
              backgroundColor: theme.colors.brand.primary,
              flexDirection: flexRow(IS_RTL),
            },
          ]}
        >
          <UIText variant="caption" weight="bold" style={{ color: "#fff" }}>
            {t("home.todayBrowseShop")}
          </UIText>
          <Ionicons name={FWD} size={13} color="#fff" />
        </PressableScale>
      </View>
    </View>
  );
});

const s = StyleSheet.create({
  wrap: { paddingTop: 18, gap: 10 },
  header: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  viewAll: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9999,
  },
  card: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  allGoodCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  allGoodRow: { alignItems: "center", gap: 12 },
  allGoodTile: { width: 44, height: 44, borderRadius: 14 },
  allGoodCta: {
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 10,
  },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  cardBody: { flex: 1, minWidth: 0, gap: 3 },
  metaRow: { flexDirection: flexRow(IS_RTL), alignItems: "center", gap: 8 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 9999 },
  cta: { flexDirection: flexRow(IS_RTL), alignItems: "center", gap: 2 },
});

const hero = StyleSheet.create({
  card: {
    borderRadius: 18,
    padding: 16,
    gap: 14,
    borderWidth: 1.5,
  },
  topRow: { alignItems: "center", gap: 12 },
  iconTile: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaChip: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9999,
  },
  progressRow: { alignItems: "center", paddingHorizontal: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotLine: { flex: 1, height: 2.5, marginHorizontal: 4, borderRadius: 1.5 },
  footRow: {
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});

const styles = StyleSheet.create({
  pillText: { fontSize: 10, lineHeight: 14 },
});
