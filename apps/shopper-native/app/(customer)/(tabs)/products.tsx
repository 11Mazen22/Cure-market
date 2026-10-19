import React, { useCallback, useMemo } from "react";
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import Animated from "react-native-reanimated";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { fetchCategories } from "@/services/productsApi";
import type { NativeCategory } from "@/features/products/types";
import { CategoryCard } from "@/components/CategoryCard";
import { Text, EmptyState, ErrorState, useTheme } from "@pharmacy/ui-native";
import { useCartStore } from "@/stores/cart";
import { useMountTiming } from "@/lib/devTiming";
import { flexRow, isRtl, textAlignStart } from "@/utils/layout";
import { useTranslation } from "react-i18next";
import { useScreenLayout } from "@/utils/responsive";
import { useTabSwipeGesture } from "@/shared/navigation/useTabSwipeGesture";

const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);
const GRID_GAP = 12;

export default function ProductsScreen() {
  useMountTiming("ProductsScreen");
  const { gesture, animatedStyle } = useTabSwipeGesture("products");
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const cartCount = useCartStore((s) => s.itemCount());
  const { theme } = useTheme();
  const lang = i18n.language === "en" ? "en" as const : "ar" as const;

  const { pagePad, numColumns, width } = useScreenLayout();
  const catCols = Math.min(numColumns, 3);
  const cellW = Math.floor((width - pagePad * 2 - GRID_GAP * (catCols - 1)) / catCols);

  const { data: rawCategories = [], isLoading: catsLoading, isError, refetch } = useQuery({
    queryKey: ["categories"],
    queryFn: fetchCategories,
    staleTime: 10 * 60_000,
  });

  const categories = useMemo(() => {
    return rawCategories.some((c) => c.count > 0) ? rawCategories.filter((c) => c.count > 0) : rawCategories;
  }, [rawCategories]);

  const goSearch = useCallback(() => { if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {}); router.push("/(customer)/(shop)/search"); }, [router]);
  const goCart = useCallback(() => { if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {}); router.push("/(customer)/(tabs)/cart"); }, [router]);
  const goCategory = useCallback(
    (item: { id: string; nameEn?: string; name: string }) => router.push({ pathname: "/(customer)/(shop)/category/[id]", params: { id: item.id, nameEn: item.nameEn ?? "", name: item.name ?? "" } }),
    [router]
  );
  const retry = useCallback(async () => { await refetch(); }, [refetch]);

  const ListHeaderComponent = useCallback(() => (
    <>
      <View style={[s.header, { paddingTop: 10, paddingHorizontal: pagePad, backgroundColor: theme.colors.canvas.surface, borderBottomColor: theme.colors.border.default }]}>
        <View style={[s.headerRow, { flexDirection: flexRow(IS_RTL) }]}>
          <View style={[s.headerLeft, { flexDirection: flexRow(IS_RTL) }]}>
            <View style={[s.headerIconTile, { backgroundColor: theme.colors.brand.primaryLight }]}>
              <Ionicons name="grid-outline" size={22} color={theme.colors.brand.primary} />
            </View>
            <View>
              <Text variant="caption" weight="bold" style={{ color: theme.colors.brand.primary, textAlign: TEXT_START }}>
                {t("products.headerEyebrow")}
              </Text>
              <Text variant="h3" style={{ color: theme.colors.text.primary, textAlign: TEXT_START }}>
                {t("products.title")}
              </Text>
            </View>
          </View>

          <Pressable onPress={goCart} accessibilityRole="button" accessibilityLabel={t("tabs.cart")} style={[s.cartBtn, { backgroundColor: theme.colors.canvas.surfaceMuted, borderColor: theme.colors.border.default }]}>
            <Ionicons name="bag-outline" size={19} color={theme.colors.text.primary} />
            {cartCount > 0 && (
              <View style={[s.cartBadge, { backgroundColor: theme.colors.brand.primary, borderColor: theme.colors.canvas.surface }]}>
                <Text variant="caption" weight="black" style={{ color: "#fff", fontSize: 9 }}>{cartCount > 9 ? "9+" : cartCount}</Text>
              </View>
            )}
          </Pressable>
        </View>

        <Pressable onPress={goSearch} accessibilityRole="button" accessibilityLabel={t("search.placeholder")} style={[s.searchBar, { flexDirection: flexRow(IS_RTL), backgroundColor: theme.colors.canvas.surfaceMuted, borderColor: theme.colors.border.default }]}>
          <View style={[s.searchIconWell, { backgroundColor: theme.colors.brand.primaryLight }]}><Ionicons name="search" size={18} color={theme.colors.brand.primary} /></View>
          <Text variant="body" style={{ color: theme.colors.text.muted, flex: 1, textAlign: TEXT_START }}>
            {t("search.placeholder")}
          </Text>
          <Ionicons name="arrow-forward" size={16} color={theme.colors.text.muted} />
        </Pressable>
      </View>
      <View style={[s.sectionHead, { paddingHorizontal: pagePad, flexDirection: flexRow(IS_RTL) }]}>
        <View style={{ flex: 1 }}>
          <Text variant="caption" weight="bold" style={{ color: theme.colors.brand.primary, textAlign: TEXT_START }}>{t("products.sectionEyebrow")}</Text>
          <Text variant="h4" weight="bold" style={{ color: theme.colors.text.primary, textAlign: TEXT_START }}>{t("products.sectionTitle")}</Text>
        </View>
        {!catsLoading && <View style={[s.countPill, { backgroundColor: theme.colors.brand.primaryLight }]}><Text variant="caption" weight="bold" style={{ color: theme.colors.brand.primary }}>{categories.length} {t("products.statCategories")}</Text></View>}
      </View>
    </>
  ), [catsLoading, categories.length, pagePad, theme, t, goCart, cartCount, goSearch]);

  const renderItem = useCallback(({ item, index }: { item: NativeCategory; index: number }) => (
    <View style={{ width: cellW, marginBottom: GRID_GAP }}>
      <CategoryCard category={item} gradientIdx={index} lang={lang} variant="grid" onPress={() => goCategory(item)} />
    </View>
  ), [cellW, lang, goCategory]);

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[s.root, { backgroundColor: theme.colors.canvas.background }, animatedStyle]}>
        <StatusBar style="dark" />
          <FlatList
            data={catsLoading || isError ? [] : categories}
            keyExtractor={(item) => item.id}
            numColumns={catCols}
            key={catCols}
            renderItem={renderItem}
            ListHeaderComponent={ListHeaderComponent}
            ListEmptyComponent={catsLoading
              ? <View style={s.listState}><ActivityIndicator size="large" color={theme.colors.brand.primary} /></View>
              : isError
                ? <ErrorState message={t("errors.network")} retry={retry} />
                : <EmptyState illustrationName="empty" title={t("products.noProducts")} />}
            contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
            columnWrapperStyle={{ gap: GRID_GAP, paddingHorizontal: pagePad }}
            showsVerticalScrollIndicator={false}
          />
      </Animated.View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  header: { gap: 16, paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  headerRow: { alignItems: "center", justifyContent: "space-between" },
  headerLeft: { alignItems: "center", gap: 12 },
  headerIconTile: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  cartBtn: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  cartBadge: { position: "absolute", top: -2, end: -4, minWidth: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, borderWidth: 2 },
  searchBar: { height: 50, borderRadius: 16, alignItems: "center", paddingHorizontal: 7, gap: 10, borderWidth: 1 },
  searchIconWell: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  sectionHead: { alignItems: "center", marginTop: 22, marginBottom: 14 },
  countPill: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999 },
  listState: { minHeight: 180, alignItems: "center", justifyContent: "center" },
});
