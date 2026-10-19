/**
 * HomeSkeleton — loading placeholder for the customer home page.
 *
 * Mirrors the geometry of the clean editorial DeliveryHeader + Hero +
 * CategoryStrip + Product rail to prevent layout shift when data resolves.
 */

import React, { memo } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Skeleton as KitSkeleton, useTheme } from "@pharmacy/ui-native";
import { useScreenLayout } from "@/utils/responsive";
import { flexRow, isRtl } from "@/utils/layout";

const IS_RTL = isRtl();

export const HomeSkeleton = memo(function HomeSkeleton() {
  const { pagePad, width } = useScreenLayout();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={s.root} accessibilityLabel="Loading" accessibilityLiveRegion="polite">
      {/* Editorial Header + Hero skeleton */}
      <View
        style={[
          s.heroCard,
          {
            paddingTop: Math.max(insets.top, 12) + 8,
            paddingHorizontal: pagePad,
            backgroundColor: theme.colors.canvas.surface,
            borderBottomColor: theme.colors.border.default,
          },
        ]}
      >
        <View style={[s.topBarRow, { flexDirection: flexRow(IS_RTL) }]}>
          <View style={[s.brandCluster, { flexDirection: flexRow(IS_RTL) }]}>
            <KitSkeleton width={40} height={40} borderRadius={11} />
            <View style={{ gap: 5 }}>
              <KitSkeleton width={90} height={11} borderRadius={4} />
              <KitSkeleton width={140} height={15} borderRadius={5} />
            </View>
          </View>
          <KitSkeleton variant="circle" width={40} height={40} />
        </View>

        <View style={{ gap: 8, marginTop: 8 }}>
          <KitSkeleton width={120} height={22} borderRadius={999} />
          <KitSkeleton width="78%" height={24} borderRadius={6} />
          <KitSkeleton width="56%" height={14} borderRadius={4} />
        </View>

        <KitSkeleton width="100%" height={50} borderRadius={16} />

        <View style={[s.quickRow, { flexDirection: flexRow(IS_RTL) }]}>
          <KitSkeleton width="48%" height={54} borderRadius={14} />
          <KitSkeleton width="48%" height={54} borderRadius={14} />
        </View>
      </View>

      {/* Section header row */}
      <View style={[s.sectionHeader, { paddingHorizontal: pagePad }]}>
        <View style={[s.sectionHeaderLeft, { flexDirection: flexRow(IS_RTL) }]}>
          <KitSkeleton width={40} height={40} borderRadius={12} />
          <View style={{ gap: 4 }}>
            <KitSkeleton width={60} height={10} borderRadius={4} />
            <KitSkeleton width={120} height={18} borderRadius={6} />
          </View>
        </View>
        <KitSkeleton width={72} height={30} borderRadius={999} />
      </View>

      {/* Category strip */}
      <View style={[s.categoryStrip, { paddingHorizontal: pagePad }]}>
        {[1, 2, 3, 4, 5].map((k) => (
          <View key={k} style={{ alignItems: "center", gap: 6 }}>
            <KitSkeleton width={68} height={68} borderRadius={20} />
            <KitSkeleton width={56} height={10} borderRadius={4} />
          </View>
        ))}
      </View>

      {/* Product cards row */}
      <View style={[s.productRow, { paddingHorizontal: pagePad }]}>
        {[1, 2].map((k) => (
          <View key={k} style={{ width: (width - pagePad * 2 - 12) / 2, gap: 0 }}>
            <KitSkeleton width="100%" height={150} borderRadius={16} />
            <View style={{ paddingTop: 10, gap: 6 }}>
              <KitSkeleton width="60%" height={10} borderRadius={4} />
              <KitSkeleton width="80%" height={13} borderRadius={5} />
              <KitSkeleton width="40%" height={18} borderRadius={6} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
});

const s = StyleSheet.create({
  root: { flex: 1, gap: 22 },
  heroCard: {
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    borderBottomWidth: 1,
    paddingBottom: 18,
    gap: 14,
  },
  topBarRow: {
    alignItems: "center",
    justifyContent: "space-between",
  },
  brandCluster: {
    alignItems: "center",
    gap: 10,
  },
  quickRow: {
    justifyContent: "space-between",
    gap: 10,
  },
  sectionHeader: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
  },
  sectionHeaderLeft: { alignItems: "center", gap: 12 },
  categoryStrip: { flexDirection: flexRow(IS_RTL), gap: 12, paddingVertical: 4 },
  productRow: { flexDirection: flexRow(IS_RTL), gap: 12 },
});
