/**
 * OrdersScreen — editorial order history with instant status filter chips.
 */

import React, { useCallback, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { useTheme, EmptyState, Text as UIText } from "@pharmacy/ui-native";
import { theme as legacyTheme } from "@pharmacy/design-tokens";

import { useScreenLayout } from "@/utils/responsive";
import { flexRow, isRtl } from "@/utils/layout";
import { useAuth } from "@/features/auth";
import type { Order } from "@/stores/orders";
import { useOrders } from "../hooks/useOrders";
import { UnauthenticatedState } from "../components/UnauthenticatedState";
import { EmptyOrdersState }     from "../components/EmptyOrdersState";
import { OrdersHeader }         from "../components/OrdersHeader";
import { OrderCard, SkeletonCard } from "../components/OrderCard";
import { getOrdersStyles } from "../components/orders.styles";

type OrderFilterKey = "all" | "active" | "delivered" | "cancelled";

// ─── OrdersList — virtualized populated list ──────────────────────────────────

function OrdersList({
  orders, isRefetching, onRefresh, onOrderPress, showBack,
}: {
  orders:       Order[];
  isRefetching: boolean;
  onRefresh:    () => void;
  onOrderPress: (id: string) => void;
  showBack:     boolean;
}): React.ReactElement {
  const { theme, isDark } = useTheme();
  const { listS } = useMemo(() => getOrdersStyles(theme), [theme]);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t }  = useTranslation();
  const { pagePad } = useScreenLayout();
  const IS_RTL = isRtl();

  const [filter, setFilter] = useState<OrderFilterKey>("all");

  const filteredOrders = useMemo(() => {
    if (filter === "all") return orders;
    if (filter === "active") {
      return orders.filter((o) => !["delivered", "cancelled"].includes(o.status));
    }
    if (filter === "delivered") {
      return orders.filter((o) => o.status === "delivered");
    }
    return orders.filter((o) => o.status === "cancelled");
  }, [orders, filter]);

  const filterChips: { key: OrderFilterKey; label: string; count: number }[] = useMemo(() => [
    { key: "all", label: t("common.all", { defaultValue: "All" }), count: orders.length },
    {
      key: "active",
      label: t("orders.processing", { defaultValue: "Active" }),
      count: orders.filter((o) => !["delivered", "cancelled"].includes(o.status)).length,
    },
    {
      key: "delivered",
      label: t("orders.delivered", { defaultValue: "Delivered" }),
      count: orders.filter((o) => o.status === "delivered").length,
    },
    {
      key: "cancelled",
      label: t("orders.cancelled"),
      count: orders.filter((o) => o.status === "cancelled").length,
    },
  ], [orders, t]);

  const renderItem = useCallback(
    ({ item, index }: { item: Order; index: number }) => (
      <Animated.View entering={FadeInDown.duration(340).delay(Math.min(index, 6) * 45).springify()}>
        <OrderCard order={item} onPress={onOrderPress} />
      </Animated.View>
    ),
    [onOrderPress],
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.canvas.background }}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <OrdersHeader
        t={t}
        insetsTop={insets.top}
        orders={orders}
        showBack={showBack}
        onBack={() => router.back()}
      />

      {/* Filter chips bar */}
      <View
        style={[
          filterStyles.filterBar,
          {
            backgroundColor: theme.colors.canvas.surface,
            borderBottomColor: theme.colors.border.default,
          },
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[
            filterStyles.filterScroll,
            { paddingHorizontal: pagePad, flexDirection: flexRow(IS_RTL) },
          ]}
        >
          {filterChips.map((chip) => {
            const active = filter === chip.key;
            return (
              <Pressable
                key={chip.key}
                onPress={() => setFilter(chip.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  filterStyles.chip,
                  {
                    flexDirection: flexRow(IS_RTL),
                    backgroundColor: active
                      ? theme.colors.brand.primary
                      : theme.colors.canvas.surfaceMuted,
                    borderColor: active
                      ? theme.colors.brand.primary
                      : theme.colors.border.default,
                  },
                ]}
              >
                <UIText
                  style={[
                    filterStyles.chipLabel,
                    { color: active ? "#FFFFFF" : theme.colors.text.secondary },
                  ]}
                >
                  {chip.label}
                </UIText>
                <View
                  style={[
                    filterStyles.chipBadge,
                    {
                      backgroundColor: active
                        ? "rgba(255,255,255,0.22)"
                        : theme.colors.canvas.surface,
                    },
                  ]}
                >
                  <UIText
                    style={[
                      filterStyles.chipCount,
                      { color: active ? "#FFFFFF" : theme.colors.text.muted },
                    ]}
                  >
                    {chip.count}
                  </UIText>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        data={filteredOrders}
        keyExtractor={(o) => o.id}
        contentContainerStyle={
          [
            listS.listContent,
            { paddingHorizontal: pagePad, paddingBottom: insets.bottom + 32, flexGrow: 1 },
          ]
        }
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={onRefresh}
            tintColor={theme.colors.brand.primary}
            colors={[theme.colors.brand.primary]}
          />
        }
        ListEmptyComponent={
          <View style={{ flex: 1, justifyContent: "center", paddingVertical: 48 }}>
            <EmptyState
              illustrationName="empty"
              title={t("orders.empty")}
              subtitle={t("orders.emptyDescription")}
              action={{
                label: t("common.all"),
                onPress: () => setFilter("all"),
              }}
            />
          </View>
        }
        renderItem={renderItem}
      />
    </View>
  );
}

const filterStyles = StyleSheet.create({
  filterBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
  },
  filterScroll: {
    gap: 8,
    alignItems: "center",
  },
  chip: {
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipLabel: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: false,
  },
  chipBadge: {
    minWidth: 20,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  chipCount: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 10,
    lineHeight: 13,
    includeFontPadding: false,
  },
});

// ─── OrdersErrorState — header + network-error empty state ───────────────────

function OrdersErrorState({
  insetsTop, showBack, onBack, onRetry,
}: { insetsTop: number; showBack: boolean; onBack: () => void; onRetry: () => void }) {
  const { theme, isDark } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.canvas.background }}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <OrdersHeader t={t} insetsTop={insetsTop} orders={[]} showBack={showBack} onBack={onBack} />
      <View style={{ flex: 1, justifyContent: "center" }}>
        <EmptyState
          illustrationName="offline"
          title={t("errors.network").split(".")[0]}
          subtitle={t("errors.network")}
          action={{ label: t("common.retry"), onPress: onRetry }}
        />
      </View>
    </View>
  );
}

// ─── OrdersLoadingState — header + skeleton with responsive gutter ────────────

function OrdersLoadingState({
  insetsTop, showBack, onBack,
}: { insetsTop: number; showBack: boolean; onBack: () => void }) {
  const { theme, isDark } = useTheme();
  const { listS } = useMemo(() => getOrdersStyles(theme), [theme]);
  const { t } = useTranslation();
  const { pagePad } = useScreenLayout();
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.canvas.background }}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <OrdersHeader t={t} insetsTop={insetsTop} orders={[]} showBack={showBack} onBack={onBack} />
      <View style={[listS.skeletonContainer, { paddingHorizontal: pagePad }]}>
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </View>
    </View>
  );
}

// ─── OrdersScreen — root ──────────────────────────────────────────────────────

export interface OrdersScreenProps {
  showBack?: boolean;
}

export function OrdersScreen({ showBack = true }: OrdersScreenProps): React.ReactElement {
  const router   = useRouter();
  const { user } = useAuth();
  const insets   = useSafeAreaInsets();

  const {
    data:        orders        = [],
    isLoading,
    isRefetching,
    refetch,
    isSuccess,
    isError,
  } = useOrders(user?.id);

  const handleOrderPress = useCallback(
    (orderId: string) => router.push(`/order/${orderId}`),
    [router],
  );
  const handleRefresh = useCallback(() => { void refetch(); }, [refetch]);

  // ── Unauthenticated ──────────────────────────────────────────────────────────
  if (!user) return <UnauthenticatedState showBack={showBack} />;

  // ── Loading ──────────────────────────────────────────────────────────────────
  if (isLoading) {
    return <OrdersLoadingState insetsTop={insets.top} showBack={showBack} onBack={() => router.back()} />;
  }

  // ── Error ────────────────────────────────────────────────────────────────────
  if (isError && orders.length === 0) {
    return (
      <OrdersErrorState
        insetsTop={insets.top}
        showBack={showBack}
        onBack={() => router.back()}
        onRetry={() => { void refetch(); }}
      />
    );
  }

  // ── Empty ────────────────────────────────────────────────────────────────────
  if (isSuccess && orders.length === 0) return <EmptyOrdersState showBack={showBack} />;

  // ── Populated ────────────────────────────────────────────────────────────────
  return (
    <OrdersList
      orders={orders}
      isRefetching={isRefetching}
      onRefresh={handleRefresh}
      onOrderPress={handleOrderPress}
      showBack={showBack}
    />
  );
}
