/**
 * Search — Reactive white-label & dark-mode-ready search experience (V2/V4).
 *
 * Search-fix invariant (PROTECTED — DO NOT TOUCH):
 *   - resolvedDebouncedQ → useProductSearch({ query: resolvedDebouncedQ })
 *   - resolvedSubmitted  → useInfiniteProducts({ search: resolvedSubmitted })
 *   - <Hl qAlt={resolvedDebouncedQ} />
 *   - <SuggRow queryResolved={resolvedDebouncedQ} />
 *   Recents, popular-search RPC, and log_search_event analytics unchanged.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { useTranslation } from "react-i18next";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn, FadeInDown, FadeOut } from "react-native-reanimated";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useDebounce } from "@/hooks/useDebounce";
import { fetchCategories } from "@/services/productsApi";
import { ProductGrid, useInfiniteProducts, useProductSearch } from "@/features/products";
import { resolveSmartQuery, detectSearchLang } from "@/utils/searchUtils";
import { useScreenTrace } from "@/features/observability";
import { useScreenLayout } from "@/utils/responsive";
import { supabase } from "@/lib/supabase";
import { ProductCardSkeleton } from "@/components/ui/Skeleton";
import { Text as UIText, useTheme, kit, type NativeTheme } from "@pharmacy/ui-native";
import { theme as legacyTheme } from "@pharmacy/design-tokens";
import { formatPrice, safeUri } from "@/utils/format";
import { flexRow, isRtl, textAlignStart, FORWARD_CHEVRON, BACK_CHEVRON } from "@/utils/layout";
import { useAuth } from "@/features/auth";
import { useMerchantConfig } from "@/config/merchantConfig";
import type { NativeProduct, NativeCategory } from "@/services/productsApi";

// ═══════════════════════════════════════════════════════════════════════════════
// LAYOUT CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════════

const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);
const INPUT_ALIGN = TEXT_START as "left" | "right" | "center";
const H_PAD = 20;

type IoniconsName = React.ComponentProps<typeof Ionicons>["name"];
type SortKey = "relevance" | "newest" | "price_asc" | "price_desc" | "name_asc";

const SORT_KEYS: Record<SortKey, string> = {
  relevance: "search.sortRelevance",
  newest: "search.sortNewest",
  price_asc: "search.sortPriceAsc",
  price_desc: "search.sortPriceDesc",
  name_asc: "search.sortNameAsc",
};

const HEALTH_GOALS_META: Array<{
  icon: IoniconsName;
  labelKey: string;
  termKey: string;
  colors: [string, string];
}> = [
  { icon: "fitness-outline", labelKey: "search.goalFitness", termKey: "search.goalTermFitness", colors: ["#E0F7FA", "#B2EBF2"] },
  { icon: "moon-outline", labelKey: "search.goalSleep", termKey: "search.goalTermSleep", colors: ["#EDE7F6", "#D1C4E9"] },
  { icon: "heart-outline", labelKey: "search.goalHeart", termKey: "search.goalTermHeart", colors: ["#FCE4EC", "#F8BBD0"] },
  { icon: "shield-checkmark-outline", labelKey: "search.goalImmunity", termKey: "search.goalTermImmunity", colors: ["#E8F5E9", "#C8E6C9"] },
];

// ═══════════════════════════════════════════════════════════════════════════════
// CATEGORY ICON RESOLVER (unchanged)
// ═══════════════════════════════════════════════════════════════════════════════

function getCategoryIcon(name: string): IoniconsName {
  const n = (name ?? "").toLowerCase();
  if (/شعر|hair/.test(n)) return "cut-outline";
  if (/بشرة|وجه|skin|face/.test(n)) return "hand-left-outline";
  if (/تجميل|مكياج|makeup|cosmetic/.test(n)) return "color-palette-outline";
  if (/فم|أسنان|dental|oral/.test(n)) return "happy-outline";
  if (/عطر|روائح|perfume|fragrance/.test(n)) return "flower-outline";
  if (/إسعاف|طوارئ|first.aid|مطهر/.test(n)) return "medkit-outline";
  if (/فيتامين|vitamin|مكمل|supplement/.test(n)) return "nutrition-outline";
  if (/طفل|رضيع|baby|infant/.test(n)) return "happy-outline";
  if (/أم|حمل|maternity|pregnancy/.test(n)) return "heart-outline";
  if (/جهاز|device|قياس|pressure/.test(n)) return "pulse-outline";
  if (/مضاد|antibiotic|مناعة|immune/.test(n)) return "shield-checkmark-outline";
  if (/ألم|pain|مسكن|analgesic/.test(n)) return "bandage-outline";
  if (/سكر|diabetes|ضغط|blood/.test(n)) return "water-outline";
  if (/عظ|joint|مفصل|bone/.test(n)) return "body-outline";
  if (/عين|eye|نظر|vision/.test(n)) return "eye-outline";
  if (/صدر|رئة|lung|chest|respiratory/.test(n)) return "cloudy-outline";
  if (/قلب|heart|cardio/.test(n)) return "heart-circle-outline";
  if (/أدو|دواء|medicine|drug/.test(n)) return "medical-outline";
  return "grid-outline";
}

// ═══════════════════════════════════════════════════════════════════════════════
// MATCH HIGHLIGHT
// ═══════════════════════════════════════════════════════════════════════════════

function Hl({
  text,
  q,
  qAlt,
  style,
  lines,
  hlStyle,
}: {
  text: string;
  q: string;
  qAlt?: string;
  style?: StyleProp<TextStyle>;
  lines?: number;
  hlStyle: StyleProp<TextStyle>;
}) {
  const render = (matchQ: string) => {
    const lower = text.toLowerCase();
    const ql = matchQ.toLowerCase().trim();
    const idx = lower.indexOf(ql);
    if (idx < 0) return null;
    return (
      <UIText style={style} numberOfLines={lines}>
        {text.slice(0, idx)}
        <UIText style={hlStyle}>{text.slice(idx, idx + ql.length)}</UIText>
        {text.slice(idx + ql.length)}
      </UIText>
    );
  };
  if (!q || q.length < 2) return <UIText style={style} numberOfLines={lines}>{text}</UIText>;
  return (
    render(q) ??
    (qAlt && qAlt.length >= 2 ? render(qAlt) : null) ?? (
      <UIText style={style} numberOfLines={lines}>
        {text}
      </UIText>
    )
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// SUGGESTION ROW
// ═══════════════════════════════════════════════════════════════════════════════

const SuggRow = React.memo(function SuggRow({
  product,
  query,
  queryResolved,
  onPress,
  index,
  selected,
  s,
  theme,
}: {
  product: NativeProduct;
  query: string;
  queryResolved: string;
  onPress: (p: NativeProduct) => void;
  index: number;
  selected: boolean;
  s: ReturnType<typeof getStyles>;
  theme: NativeTheme;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "ar";
  const name = product.nameAr ?? product.name;
  const validImg = safeUri(product.imageUrl);
  const [imgFailed, setImgFailed] = useState(false);
  const handlePress = useCallback(() => onPress(product), [onPress, product]);
  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 8) * 20).duration(180)}>
      <Pressable onPress={handlePress} style={s.suggRowTouchable}>
        {({ pressed }) => (
          <View style={[s.suggRow, (pressed || selected) && s.suggRowActive]}>
            <View style={s.suggThumb}>
              {validImg && !imgFailed ? (
                <Image
                  source={{ uri: validImg }}
                  style={{ width: "100%", height: "100%" }}
                  contentFit="contain"
                  transition={80}
                  onError={() => setImgFailed(true)}
                />
              ) : (
                <Ionicons name="cube-outline" size={14} color={theme.colors.text.muted} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Hl
                text={name}
                q={query}
                qAlt={queryResolved}
                style={s.suggName}
                hlStyle={s.hlMatch}
                lines={1}
              />
              <UIText style={s.suggCat} numberOfLines={1}>
                {product.categoryName}
              </UIText>
            </View>
            {!product.inStock ? (
              <View style={s.suggOos}>
                <UIText style={s.suggOosText}>{t("common.outOfStock")}</UIText>
              </View>
            ) : (
              <UIText style={s.suggPrice}>{formatPrice(product.price, lang)}</UIText>
            )}
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
});

// ═══════════════════════════════════════════════════════════════════════════════
// INLINE DISCOVERY COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

const SearchModeCard = React.memo(function SearchModeCard({
  icon,
  label,
  sub,
  primary,
  onPress,
  s,
  theme,
}: {
  icon: IoniconsName;
  label: string;
  sub: string;
  primary?: boolean;
  onPress: () => void;
  s: ReturnType<typeof getStyles>;
  theme: NativeTheme;
}) {
  const handlePress = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    onPress();
  }, [onPress]);

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={s.modeCardTouchable}
    >
      {({ pressed }) => (
        <View
          style={[
            s.modeCard,
            primary && s.modeCardPrimary,
            pressed && (primary ? s.modeCardPrimaryPressed : s.modeCardPressed),
          ]}
        >
          <View style={[s.modeIconWrap, primary && s.modeIconWrapPrimary]}>
            <Ionicons
              name={icon}
              size={22}
              color={primary ? "#FFFFFF" : theme.colors.brand.primary}
            />
          </View>
          <UIText
            numberOfLines={1}
            style={[s.modeLabel, primary && s.modeLabelPrimary]}
          >
            {label}
          </UIText>
          <UIText
            numberOfLines={1}
            style={[s.modeSub, primary && s.modeSubPrimary]}
          >
            {sub}
          </UIText>
        </View>
      )}
    </Pressable>
  );
});

const ConcernTile = React.memo(function ConcernTile({
  icon,
  label,
  tint,
  tone,
  onPress,
  s,
}: {
  icon: IoniconsName;
  label: string;
  tint: string;
  tone: string;
  onPress: () => void;
  s: ReturnType<typeof getStyles>;
}) {
  const { width } = useScreenLayout();
  const concernW = Math.floor((width - H_PAD * 2 - 10 * 2) / 3);

  const handlePress = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    onPress();
  }, [onPress]);

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[s.concernTileTouchable, { width: concernW }]}
    >
      {({ pressed }) => (
        <View style={[s.concernTile, pressed && s.concernTilePressed]}>
          <View style={[s.concernIconWrap, { backgroundColor: tint }]}>
            <Ionicons name={icon} size={22} color={tone} />
          </View>
          <UIText style={s.concernLabel} numberOfLines={1}>
            {label}
          </UIText>
        </View>
      )}
    </Pressable>
  );
});

const HealthGoalCard = React.memo(function HealthGoalCard({
  icon,
  label,
  colors,
  onPress,
  s,
  theme,
}: {
  icon: IoniconsName;
  label: string;
  colors: [string, string];
  onPress: () => void;
  s: ReturnType<typeof getStyles>;
  theme: NativeTheme;
}) {
  const handlePress = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    onPress();
  }, [onPress]);

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={s.goalCardTouchable}
    >
      {({ pressed }) => (
        <View
          style={[
            s.goalCard,
            {
              backgroundColor: theme.isDark
                ? theme.colors.canvas.surface
                : colors[0],
              borderColor: theme.colors.border.subtle,
              borderWidth: StyleSheet.hairlineWidth,
            },
            pressed && s.goalCardPressed,
          ]}
        >
          <View
            style={[
              s.goalCardIconWrap,
              {
                backgroundColor: theme.isDark
                  ? theme.colors.canvas.surfaceMuted
                  : colors[1],
              },
            ]}
          >
            <Ionicons
              name={icon}
              size={22}
              color={theme.isDark ? theme.colors.brand.primary : "#0A1220"}
            />
          </View>
          <UIText style={s.goalCardLabel} numberOfLines={1}>
            {label}
          </UIText>
        </View>
      )}
    </Pressable>
  );
});

// ═══════════════════════════════════════════════════════════════════════════════
// SCREEN
// ═══════════════════════════════════════════════════════════════════════════════

export default function SearchScreen() {
  useScreenTrace("search");
  const { t, i18n } = useTranslation();
  const { theme } = useTheme();
  const { features } = useMerchantConfig();
  const s = useMemo(() => getStyles(theme), [theme]);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInput>(null);
  const { user } = useAuth();
  const { width } = useScreenLayout();
  const catW = Math.floor((width - H_PAD * 2 - 8 * 2) / 3);

  const catLabel = useCallback(
    (cat: NativeCategory) =>
      i18n.language === "en" ? cat.nameEn || cat.name : cat.name || cat.nameEn,
    [i18n.language],
  );

  const concernMeta = useMemo(
    () => [
      {
        icon: "bandage-outline" as IoniconsName,
        labelKey: "search.concernPain",
        termKey: "search.concernTermPain",
        tint: theme.colors.status.errorBg,
        tone: theme.colors.status.error,
      },
      {
        icon: "thermometer-outline" as IoniconsName,
        labelKey: "search.concernCold",
        termKey: "search.concernTermCold",
        tint: theme.colors.brand.primaryLight,
        tone: theme.colors.brand.primary,
      },
      {
        icon: "leaf-outline" as IoniconsName,
        labelKey: "search.concernAllergy",
        termKey: "search.concernTermAllergy",
        tint: theme.colors.status.successBg,
        tone: theme.colors.status.success,
      },
      {
        icon: "sparkles-outline" as IoniconsName,
        labelKey: "search.concernSkin",
        termKey: "search.concernTermSkin",
        tint: theme.colors.status.warningBg,
        tone: theme.colors.status.warning,
      },
      {
        icon: "nutrition-outline" as IoniconsName,
        labelKey: "search.concernVitamin",
        termKey: "search.concernTermVitamin",
        tint: theme.colors.brand.primaryLight,
        tone: theme.colors.brand.primary,
      },
      {
        icon: "happy-outline" as IoniconsName,
        labelKey: "search.concernBaby",
        termKey: "search.concernTermBaby",
        tint: theme.colors.status.warningBg,
        tone: theme.colors.status.warning,
      },
    ],
    [theme],
  );

  const trendingMeta = useMemo(
    () => [
      { termKey: "search.trending0", icon: "medkit" as IoniconsName, color: theme.colors.brand.primary },
      { termKey: "search.trending1", icon: "medical" as IoniconsName, color: theme.colors.brand.primary },
      { termKey: "search.trending2", icon: "sunny-outline" as IoniconsName, color: theme.colors.status.warning },
      { termKey: "search.trending3", icon: "fitness" as IoniconsName, color: theme.colors.status.error },
      { termKey: "search.trending4", icon: "thermometer" as IoniconsName, color: theme.colors.brand.primary },
      { termKey: "search.trending5", icon: "water-outline" as IoniconsName, color: theme.colors.brand.primary },
    ],
    [theme],
  );

  const rankColors = useMemo<Record<number, string>>(
    () => ({
      0: "#D97706",
      1: "#6B7280",
      2: theme.colors.brand.primary,
    }),
    [theme.colors.brand.primary],
  );

  const rankTints = useMemo<Record<number, string>>(
    () => ({
      0: theme.colors.status.warningBg,
      1: theme.colors.canvas.surfaceMuted,
      2: theme.colors.brand.primaryLight,
    }),
    [theme],
  );

  // ── State ──
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [focused, setFocused] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>("relevance");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [catFilter, setCatFilter] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [recents, setRecents] = useState<string[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(-1);

  const debouncedQ = useDebounce(query.trim(), 200);
  const RECENTS_KEY = "um_search_recents_v1";

  // ── Smart bilingual resolution (PROTECTED — DO NOT TOUCH) ──
  const searchResolution = useMemo(
    () => (debouncedQ.length >= 2 ? resolveSmartQuery(debouncedQ) : null),
    [debouncedQ],
  );
  const translationHintText = useMemo(() => {
    const raw = searchResolution?.displayHint;
    if (!raw) return null;
    if (raw.includes(":")) return raw.split(":").slice(1).join(":").trim();
    return raw;
  }, [searchResolution]);

  const resolvedDebouncedQ = useMemo(() => {
    if (debouncedQ.length < 2) return debouncedQ;
    const term = searchResolution?.term;
    return term && term.length > 0 ? term : debouncedQ;
  }, [debouncedQ, searchResolution]);

  const resolvedSubmitted = useMemo(() => {
    if (!submitted || submitted.length < 2) return submitted;
    const { term } = resolveSmartQuery(submitted);
    return term && term.length > 0 ? term : submitted;
  }, [submitted]);

  const showSugg = focused && debouncedQ.length >= 2 && debouncedQ !== submitted;
  const hasResults = submitted.length >= 2;

  useEffect(() => {
    setSelectedIdx(-1);
  }, [debouncedQ]);

  // ── Data (PROTECTED) ──
  const { data: categories } = useQuery({
    queryKey: ["searchCategories"],
    queryFn: fetchCategories,
    staleTime: 10 * 60_000,
  });

  const { data: popularData } = useQuery({
    queryKey: ["popularSearches"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_popular_searches", {
        p_limit: 6,
        p_days: 7,
      });
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
  });

  const isQualityQuery = (q: string) => {
    if (!q || q.length < 2) return false;
    if (/[؀-ۿ]/.test(q)) return true;
    if (/^[a-zA-Z\s\-]{3,}$/.test(q) && q.length >= 3) return true;
    return false;
  };
  const popularSearches: string[] = Array.isArray(popularData)
    ? (popularData as Array<{ query: string }>)
        .map((r) => r.query)
        .filter((q) => Boolean(q) && isQualityQuery(q))
    : [];

  useEffect(() => {
    AsyncStorage.getItem(RECENTS_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) setRecents(parsed as string[]);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { products: suggestions, isLoading: suggFetching } = useProductSearch({
    query: resolvedDebouncedQ,
    enabled: showSugg,
  });

  const {
    products: results,
    totalCount,
    isLoading: resultsLoading,
    isFetching: resultsFetching,
    isFetchingNextPage,
    isRefreshing: resultsRefreshing,
    hasNextPage,
    fetchNextPage,
    refetch: refetchResults,
  } = useInfiniteProducts({
    search: resolvedSubmitted || undefined,
    sortBy,
    inStock: inStockOnly || undefined,
    categoryId: catFilter ?? undefined,
    pageSize: 20,
    enabled: hasResults,
  });

  const isSearching =
    hasResults && (resultsLoading || (resultsFetching && !results.length));

  // ── Persist recents + analytics (PROTECTED) ──
  useEffect(() => {
    if (submitted.length > 1 && results.length > 0) {
      setRecents((prev) => {
        const next = [submitted, ...prev.filter((x) => x !== submitted)].slice(
          0,
          8,
        );
        AsyncStorage.setItem(RECENTS_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
      void (async () => {
        try {
          await supabase.rpc("log_search_event", {
            p_query: submitted,
            p_result_count: totalCount,
            p_source: "native",
          });
        } catch {
          // best-effort
        }
      })();
    }
  }, [submitted, results.length, totalCount]);

  // ── Handlers ──
  const submit = useCallback(
    (text?: string) => {
      const q = (text ?? query).trim();
      if (!q) return;
      setSubmitted(q);
      setQuery(q);
      setSortBy("relevance");
      setSelectedIdx(-1);
      Keyboard.dismiss();
      if (Platform.OS !== "web")
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    },
    [query],
  );

  const tapSugg = useCallback(
    (p: NativeProduct) => {
      submit(p.nameAr ?? p.name);
    },
    [submit],
  );
  const clear = useCallback(() => {
    setQuery("");
    setSubmitted("");
    inputRef.current?.focus();
  }, []);
  const quickSearch = useCallback((term: string) => {
    setQuery(term);
    setSubmitted(term);
    Keyboard.dismiss();
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
  }, []);
  const goProduct = useCallback(
    (id: string) => {
      router.push(`/(customer)/(shop)/product/${id}`);
    },
    [router],
  );
  const goScanRx = useCallback(
    () => router.push("/(customer)/prescriptions/scan"),
    [router],
  );
  const goBrowseAll = useCallback(
    () => router.push("/(customer)/(tabs)/products"),
    [router],
  );
  const resetFilters = useCallback(() => {
    setSortBy("relevance");
    setInStockOnly(false);
    setCatFilter(null);
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
  }, []);
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const filterCount = [
    inStockOnly,
    catFilter !== null,
    sortBy !== "relevance",
  ].filter(Boolean).length;

  const grouped = useMemo(() => {
    if (!results.length) return [];
    const map = new Map<string, NativeProduct[]>();
    for (const p of results) {
      const key = p.categoryName || t("common.other");
      const arr = map.get(key) ?? [];
      arr.push(p);
      map.set(key, arr);
    }
    return Array.from(map.entries()).map(([cat, items]) => ({ cat, items }));
  }, [results, t]);

  const trendingTerms =
    popularSearches.length > 0
      ? popularSearches
      : trendingMeta.map((m) => t(m.termKey));

  const greeting = useMemo(() => {
    const raw = user?.name ?? "";
    const firstName = /\[(?:QA|TEST)\]|^(?:qa|test)(?:\b|[._-])/i.test(raw)
      ? ""
      : raw.split(" ")?.[0];
    return firstName
      ? t("search.greetUser", { name: firstName })
      : t("search.greetGuest");
  }, [user?.name, t]);

  const healthGoals = useMemo(
    () =>
      HEALTH_GOALS_META.map((g) => ({
        ...g,
        label: t(g.labelKey),
        term: t(g.termKey),
      })),
    [t],
  );

  return (
    <View style={s.screen}>
      {/* ── Sticky Header ── */}
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
          style={s.backBtn}
        >
          <Ionicons
            name={BACK_CHEVRON}
            size={20}
            color={theme.colors.text.primary}
          />
        </Pressable>

        {hasResults && !isSearching && totalCount > 0 ? (
          <Animated.View entering={FadeIn.duration(220)} style={s.resultsMeta}>
            <UIText style={s.resultsCount}>
              {totalCount.toLocaleString()}
            </UIText>
            <UIText style={s.resultsDot}>{" · "}</UIText>
            <UIText style={s.resultsQuery} numberOfLines={1}>
              {`"${submitted}"`}
            </UIText>
          </Animated.View>
        ) : (
          <View style={s.titleStack}>
            <UIText style={s.greet} numberOfLines={1}>
              {greeting}
            </UIText>
            <UIText
              style={s.displayTitle}
              accessibilityRole="header"
              numberOfLines={1}
            >
              {t("search.displayTitle")}
            </UIText>
            <UIText style={s.displaySub} numberOfLines={1}>
              {t("search.subtitleLine")}
            </UIText>
          </View>
        )}

        {/* Command bar */}
        <View style={[s.bar, focused && s.barFocused]}>
          <View style={s.barIconWrap}>
            {suggFetching || isSearching ? (
              <ActivityIndicator
                size="small"
                color={theme.colors.brand.primary}
              />
            ) : (
              <Ionicons
                name="search"
                size={20}
                color={
                  focused
                    ? theme.colors.brand.primary
                    : theme.colors.text.muted
                }
              />
            )}
          </View>

          <TextInput
            ref={inputRef}
            style={[s.barInput, { writingDirection: IS_RTL ? "rtl" : "ltr" }]}
            placeholder={t("search.placeholderShort")}
            placeholderTextColor={theme.colors.text.muted}
            value={query}
            onChangeText={(v) => {
              setQuery(v);
              setSelectedIdx(-1);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 160)}
            onSubmitEditing={() => {
              if (selectedIdx >= 0 && suggestions[selectedIdx])
                tapSugg(suggestions[selectedIdx]);
              else submit();
            }}
            onKeyPress={({ nativeEvent }) => {
              if (!showSugg || suggestions.length === 0) return;
              if (nativeEvent.key === "ArrowDown")
                setSelectedIdx((i) =>
                  Math.min(i + 1, suggestions.length - 1),
                );
              else if (nativeEvent.key === "ArrowUp")
                setSelectedIdx((i) => Math.max(i - 1, -1));
              else if (nativeEvent.key === "Escape") {
                setFocused(false);
                setSelectedIdx(-1);
                Keyboard.dismiss();
              }
            }}
            returnKeyType="search"
            autoCorrect={false}
            textAlign={INPUT_ALIGN}
            selectionColor={theme.colors.brand.primary}
            accessibilityLabel={t("search.placeholder")}
          />

          {query.length > 0 && (
            <Pressable
              onPress={clear}
              hitSlop={10}
              style={s.barClear}
              accessibilityRole="button"
              accessibilityLabel={t("common.clear")}
            >
              <Ionicons
                name="close"
                size={13}
                color={theme.colors.text.secondary}
              />
            </Pressable>
          )}

          <View style={s.barDivider} />

          <Pressable
            onPress={() => {
              if (Platform.OS !== "web")
                Haptics.selectionAsync().catch(() => {});
              setShowFilters((v) => !v);
            }}
            accessibilityRole="button"
            accessibilityLabel={t("search.filterLabel")}
            style={[
              s.barFilterBtn,
              (showFilters || filterCount > 0) && s.barFilterBtnOn,
            ]}
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={
                showFilters || filterCount > 0
                  ? theme.colors.text.inverse
                  : theme.colors.text.secondary
              }
            />
            {filterCount > 0 && !showFilters && (
              <View style={s.filterDot}>
                <UIText style={s.filterDotText}>{filterCount}</UIText>
              </View>
            )}
          </Pressable>
        </View>

        {translationHintText && debouncedQ.length >= 2 && (
          <Animated.View
            entering={FadeInDown.duration(180)}
            exiting={FadeOut.duration(120)}
            style={s.hintPill}
          >
            <Ionicons
              name="language-outline"
              size={12}
              color={theme.colors.brand.primary}
            />
            <UIText style={s.hintText}>{translationHintText}</UIText>
          </Animated.View>
        )}
      </View>

      {/* ── Body ── */}
      <View style={s.body}>
        {showFilters && (
          <Animated.View
            entering={FadeInDown.duration(200)}
            style={s.filterPanel}
          >
            <View style={s.filterPanelHeader}>
              <View style={s.filterPanelTitle}>
                <Ionicons
                  name="options-outline"
                  size={14}
                  color={theme.colors.text.primary}
                />
                <UIText style={s.filterTitleText}>
                  {t("search.filterTitle")}
                </UIText>
              </View>
              {filterCount > 0 && (
                <Pressable
                  onPress={resetFilters}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <UIText style={s.filterResetText}>
                    {t("search.reset")}
                  </UIText>
                </Pressable>
              )}
            </View>

            <View style={s.chipsRow}>
              {(Object.keys(SORT_KEYS) as SortKey[]).map((key) => {
                const on = sortBy === key;
                return (
                  <Pressable
                    key={key}
                    onPress={() => {
                      setSortBy(key);
                      if (Platform.OS !== "web")
                        Haptics.selectionAsync().catch(() => {});
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[s.chip, on && s.chipOn]}
                  >
                    <UIText style={[s.chipText, on && s.chipTextOn]}>
                      {t(SORT_KEYS[key])}
                    </UIText>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => {
                setInStockOnly((v) => !v);
                if (Platform.OS !== "web")
                  Haptics.selectionAsync().catch(() => {});
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: inStockOnly }}
              style={s.toggleRow}
            >
              <View style={s.toggleLeft}>
                <Ionicons
                  name="cube-outline"
                  size={15}
                  color={theme.colors.text.secondary}
                />
                <UIText style={s.toggleLabel}>
                  {t("search.inStockOnly")}
                </UIText>
              </View>
              <View style={[s.sw, inStockOnly && s.swOn]}>
                <View style={s.swThumb} />
              </View>
            </Pressable>

            {categories && categories.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.chipsRowScroll}
              >
                <Pressable
                  onPress={() => setCatFilter(null)}
                  accessibilityRole="button"
                  style={[s.chip, !catFilter && s.chipOn]}
                >
                  <UIText style={[s.chipText, !catFilter && s.chipTextOn]}>
                    {t("search.all")}
                  </UIText>
                </Pressable>
                {categories.slice(0, 12).map((cat: NativeCategory) => {
                  const on = catFilter === cat.id;
                  return (
                    <Pressable
                      key={cat.id}
                      onPress={() => setCatFilter(on ? null : cat.id)}
                      accessibilityRole="button"
                      style={[s.chip, on && s.chipOn]}
                    >
                      <UIText
                        style={[s.chipText, on && s.chipTextOn]}
                        numberOfLines={1}
                      >
                        {catLabel(cat)}
                      </UIText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </Animated.View>
        )}

        {/* ── Discovery ── */}
        {!hasResults ? (
          <ScrollView
            contentContainerStyle={[
              s.discovery,
              { paddingBottom: legacyTheme.layout.tabBarHeight + 48 },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Animated.View
              entering={FadeInDown.delay(20).duration(240)}
              style={s.section}
            >
              <View style={s.sectionHead}>
                <View style={s.sectionHeadLeft}>
                  <View style={s.sectionIconDot}>
                    <Ionicons
                      name="apps-outline"
                      size={11}
                      color={theme.colors.brand.primary}
                    />
                  </View>
                  <UIText style={s.sectionLabel}>
                    {t("search.modesEyebrow")}
                  </UIText>
                </View>
              </View>

              <View style={s.modeRow}>
                {features.enablePrescriptions && (
                  <SearchModeCard
                    icon="scan-outline"
                    label={t("search.modeScanLabel")}
                    sub={t("search.modeScanSub")}
                    onPress={goScanRx}
                    s={s}
                    theme={theme}
                  />
                )}
                <SearchModeCard
                  icon="grid-outline"
                  label={t("search.modeBrowseLabel")}
                  sub={t("search.modeBrowseSub")}
                  primary
                  onPress={goBrowseAll}
                  s={s}
                  theme={theme}
                />
              </View>
            </Animated.View>

            <Animated.View
              entering={FadeInDown.delay(30).duration(240)}
              style={s.section}
            >
              <View style={s.sectionHead}>
                <View style={s.sectionHeadLeft}>
                  <View
                    style={[
                      s.sectionIconDot,
                      { backgroundColor: theme.colors.status.warningBg },
                    ]}
                  >
                    <Ionicons
                      name="heart-outline"
                      size={11}
                      color={theme.colors.status.warning}
                    />
                  </View>
                  <UIText style={s.sectionLabel}>
                    {t("search.healthGoalsTitle")}
                  </UIText>
                </View>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.goalRowScroll}
              >
                {healthGoals.map((goal) => (
                  <HealthGoalCard
                    key={goal.labelKey}
                    icon={goal.icon}
                    label={goal.label}
                    colors={goal.colors}
                    onPress={() => quickSearch(goal.term)}
                    s={s}
                    theme={theme}
                  />
                ))}
              </ScrollView>
            </Animated.View>

            {recents.length > 0 && (
              <Animated.View
                entering={FadeInDown.delay(40).duration(240)}
                style={s.section}
              >
                <View style={s.sectionHead}>
                  <View style={s.sectionHeadLeft}>
                    <View style={s.sectionIconDot}>
                      <Ionicons
                        name="time-outline"
                        size={11}
                        color={theme.colors.brand.primary}
                      />
                    </View>
                    <UIText style={s.sectionLabel}>
                      {t("search.recentTitle")}
                    </UIText>
                  </View>
                  <Pressable
                    onPress={() => {
                      setRecents([]);
                      AsyncStorage.removeItem(RECENTS_KEY).catch(() => {});
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                  >
                    <UIText style={s.sectionClearBtn}>
                      {t("search.clearRecents")}
                    </UIText>
                  </Pressable>
                </View>
                <View style={s.chipWrap}>
                  {recents.map((term) => (
                    <Pressable
                      key={term}
                      onPress={() => quickSearch(term)}
                      accessibilityRole="button"
                      style={s.chipTouchable}
                    >
                      {({ pressed }) => (
                        <View
                          style={[s.recentChip, pressed && s.chipPressed]}
                        >
                          <Ionicons
                            name="search-outline"
                            size={11}
                            color={theme.colors.text.muted}
                          />
                          <UIText style={s.recentChipText}>{term}</UIText>
                        </View>
                      )}
                    </Pressable>
                  ))}
                </View>
              </Animated.View>
            )}

            <Animated.View
              entering={FadeInDown.delay(60).duration(240)}
              style={s.section}
            >
              <View style={s.sectionHead}>
                <View style={s.sectionHeadLeft}>
                  <View
                    style={[
                      s.sectionIconDot,
                      { backgroundColor: theme.colors.status.errorBg },
                    ]}
                  >
                    <Ionicons
                      name="medical-outline"
                      size={11}
                      color={theme.colors.status.error}
                    />
                  </View>
                  <UIText style={s.sectionLabel}>
                    {t("search.concernsTitle")}
                  </UIText>
                </View>
              </View>

              <View style={s.concernGrid}>
                {concernMeta.map((c) => (
                  <ConcernTile
                    key={c.labelKey}
                    icon={c.icon}
                    label={t(c.labelKey)}
                    tint={c.tint}
                    tone={c.tone}
                    onPress={() => quickSearch(t(c.termKey))}
                    s={s}
                  />
                ))}
              </View>
            </Animated.View>

            <Animated.View
              entering={FadeInDown.delay(80).duration(240)}
              style={s.section}
            >
              <View style={s.sectionHead}>
                <View style={s.sectionHeadLeft}>
                  <View
                    style={[
                      s.sectionIconDot,
                      { backgroundColor: theme.colors.brand.primaryLight },
                    ]}
                  >
                    <Ionicons
                      name="trending-up"
                      size={11}
                      color={theme.colors.brand.primary}
                    />
                  </View>
                  <UIText style={s.sectionLabel}>
                    {t("search.trendingTitle")}
                  </UIText>
                </View>
              </View>

              <View style={s.trendList}>
                {trendingTerms.map((term, i) => {
                  const rankColor = rankColors[i] ?? theme.colors.text.muted;
                  const rankBg =
                    rankTints[i] ?? theme.colors.canvas.surfaceMuted;
                  return (
                    <Pressable
                      key={term}
                      onPress={() => quickSearch(term)}
                      accessibilityRole="button"
                      style={s.trendPillTouchable}
                    >
                      {({ pressed }) => (
                        <View
                          style={[
                            s.trendPill,
                            pressed && s.trendPillPressed,
                          ]}
                        >
                          <View
                            style={[
                              s.trendRankBadge,
                              { backgroundColor: rankBg },
                            ]}
                          >
                            <UIText
                              style={[s.trendRank, { color: rankColor }]}
                            >
                              {String(i + 1).padStart(2, "0")}
                            </UIText>
                          </View>
                          <UIText style={s.trendTerm} numberOfLines={1}>
                            {term}
                          </UIText>
                          <Ionicons
                            name={FORWARD_CHEVRON}
                            size={14}
                            color={theme.colors.border.strong}
                          />
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </Animated.View>

            {categories && categories.length > 0 && (
              <Animated.View
                entering={FadeInDown.delay(100).duration(240)}
                style={s.section}
              >
                <View style={s.sectionHead}>
                  <View style={s.sectionHeadLeft}>
                    <View style={s.sectionIconDot}>
                      <Ionicons
                        name="grid-outline"
                        size={11}
                        color={theme.colors.brand.primary}
                      />
                    </View>
                    <UIText style={s.sectionLabel}>
                      {t("search.categoriesTitle")}
                    </UIText>
                  </View>
                </View>

                <View style={s.catGrid}>
                  {categories.slice(0, 9).map((cat) => (
                    <Pressable
                      key={cat.id}
                      onPress={() =>
                        router.push(`/(customer)/(shop)/category/${cat.id}`)
                      }
                      accessibilityRole="button"
                      style={[s.catCellTouchable, { width: catW }]}
                    >
                      {({ pressed }) => (
                        <View
                          style={[s.catCell, pressed && s.catCellPressed]}
                        >
                          <View style={s.catCellIcon}>
                            <Ionicons
                              name={getCategoryIcon(cat.name)}
                              size={24}
                              color={theme.colors.brand.primary}
                            />
                          </View>
                          <UIText style={s.catCellName} numberOfLines={2}>
                            {catLabel(cat)}
                          </UIText>
                          {cat.count > 0 && (
                            <View style={s.catCellCountBadge}>
                              <UIText style={s.catCellCount}>
                                {cat.count}+
                              </UIText>
                            </View>
                          )}
                        </View>
                      )}
                    </Pressable>
                  ))}
                </View>
              </Animated.View>
            )}
          </ScrollView>
        ) : (
          /* ── Results ── */
          <View style={{ flex: 1 }}>
            <ProductGrid
              products={results}
              onProductPress={(p) => goProduct(p.id)}
              onEndReached={
                hasNextPage && !isFetchingNextPage ? loadMore : undefined
              }
              refreshing={resultsRefreshing}
              onRefresh={refetchResults}
              contentContainerStyle={{
                paddingBottom: legacyTheme.layout.tabBarHeight + 24,
              }}
              lang={i18n.language === "en" ? "en" : "ar"}
              ListHeaderComponent={
                hasResults && grouped.length > 1 ? (
                  <Animated.View
                    entering={FadeInDown.duration(200)}
                    style={s.groupHeader}
                  >
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={s.groupChipsScroll}
                    >
                      {grouped.map((g) => {
                        const catObj = categories?.find(
                          (c) => c.name === g.cat,
                        );
                        const active = catObj && catFilter === catObj.id;
                        return (
                          <Pressable
                            key={g.cat}
                            onPress={() => {
                              if (catObj)
                                setCatFilter(
                                  catFilter === catObj.id ? null : catObj.id,
                                );
                            }}
                            accessibilityRole="button"
                            accessibilityState={{ selected: !!active }}
                            style={[s.chip, active && s.chipOn]}
                          >
                            <UIText
                              style={[s.chipText, active && s.chipTextOn]}
                            >
                              {g.cat}
                            </UIText>
                            <View
                              style={[
                                s.chipCount,
                                active && s.chipCountOn,
                              ]}
                            >
                              <UIText
                                style={[
                                  s.chipCountText,
                                  active && s.chipTextOn,
                                ]}
                              >
                                {g.items.length}
                              </UIText>
                            </View>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </Animated.View>
                ) : null
              }
              ListEmptyComponent={
                isSearching ? (
                  <View style={s.skeletonGrid}>
                    {Array.from({ length: 6 }).map((_, i) => (
                      <View key={i} style={s.skeletonCell}>
                        <ProductCardSkeleton />
                      </View>
                    ))}
                  </View>
                ) : (
                  <View style={s.emptyWrap}>
                    <View style={s.emptyIconRing}>
                      <Ionicons
                        name="search-outline"
                        size={30}
                        color={theme.colors.text.muted}
                      />
                    </View>
                    <UIText style={s.emptyTitle}>
                      {t("search.noResults")}
                    </UIText>
                    <UIText style={s.emptyBody}>
                      {detectSearchLang(submitted) === "arabic"
                        ? t("search.noResultsDescAr", { query: submitted })
                        : t("search.noResultsDescEn", { query: submitted })}
                    </UIText>
                    <UIText style={s.emptyTryLabel}>
                      {t("search.tryPopular")}
                    </UIText>
                    <View style={s.chipWrap}>
                      {trendingMeta.slice(0, 4).map((m) => {
                        const term = t(m.termKey);
                        return (
                          <Pressable
                            key={m.termKey}
                            onPress={() => quickSearch(term)}
                            accessibilityRole="button"
                            style={s.chipTouchable}
                          >
                            {({ pressed }) => (
                              <View
                                style={[
                                  s.recentChip,
                                  pressed && s.chipPressed,
                                ]}
                              >
                                <Ionicons
                                  name={m.icon}
                                  size={11}
                                  color={m.color}
                                />
                                <UIText style={s.recentChipText}>
                                  {term}
                                </UIText>
                              </View>
                            )}
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )
              }
              ListFooterComponent={
                isFetchingNextPage ? (
                  <View style={s.footerLoader}>
                    <ActivityIndicator
                      size="small"
                      color={theme.colors.brand.primary}
                    />
                  </View>
                ) : null
              }
            />
          </View>
        )}

        {/* ── Suggestions overlay ── */}
        {showSugg && (
          <Animated.View
            entering={FadeInDown.springify().damping(22).stiffness(300)}
            exiting={FadeOut.duration(120)}
            style={s.suggOverlay}
          >
            <View style={s.suggCard}>
              <View style={s.suggCardHeader}>
                <View style={s.suggCardHeaderLeft}>
                  <Ionicons
                    name="sparkles"
                    size={11}
                    color={theme.colors.brand.primary}
                  />
                  <UIText style={s.suggCardHeaderText}>
                    {t("search.suggestions")}
                  </UIText>
                </View>
                {suggFetching && (
                  <ActivityIndicator
                    size="small"
                    color={theme.colors.brand.primary}
                  />
                )}
              </View>

              <ScrollView
                bounces={false}
                keyboardShouldPersistTaps="handled"
                style={{ flexShrink: 1 }}
              >
                {!suggFetching && suggestions.length === 0 && (
                  <View style={s.suggEmpty}>
                    <Ionicons
                      name="search-outline"
                      size={20}
                      color={theme.colors.text.muted}
                    />
                    <UIText style={s.suggEmptyText}>
                      {t("search.noSuggestions", { query: debouncedQ })}
                    </UIText>
                  </View>
                )}
                {suggestions.map((p, i) => (
                  <SuggRow
                    key={p.id}
                    product={p}
                    query={debouncedQ}
                    queryResolved={resolvedDebouncedQ}
                    onPress={tapSugg}
                    index={i}
                    selected={selectedIdx === i}
                    s={s}
                    theme={theme}
                  />
                ))}
              </ScrollView>

              {suggestions.length > 0 && (
                <Pressable
                  onPress={() => submit()}
                  accessibilityRole="button"
                  style={s.suggShowAllTouchable}
                >
                  {({ pressed }) => (
                    <View
                      style={[
                        s.suggShowAll,
                        pressed && s.suggShowAllPressed,
                      ]}
                    >
                      <Ionicons
                        name="search"
                        size={13}
                        color={theme.colors.brand.primary}
                      />
                      <UIText style={s.suggShowAllText}>
                        {t("search.showAll", { query: debouncedQ })}
                      </UIText>
                    </View>
                  )}
                </Pressable>
              )}
            </View>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// DYNAMIC THEME-AWARE STYLES
// ═══════════════════════════════════════════════════════════════════════════════

function getStyles(theme: NativeTheme) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.colors.canvas.background,
    },
    header: {
      paddingHorizontal: H_PAD,
      paddingBottom: 14,
      gap: 12,
      backgroundColor: theme.colors.canvas.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border.default,
    },
    backBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.subtle,
    },
    titleStack: {
      gap: 2,
    },
    greet: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 12,
      lineHeight: 17,
      color: theme.colors.brand.primary,
      letterSpacing: IS_RTL ? 0 : 0.2,
      textAlign: TEXT_START,
      includeFontPadding: false,
    },
    displayTitle: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 28,
      lineHeight: 34,
      color: theme.colors.text.primary,
      letterSpacing: IS_RTL ? 0 : -0.5,
      textAlign: TEXT_START,
      includeFontPadding: false,
    },
    displaySub: {
      fontFamily: legacyTheme.fonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: theme.colors.text.secondary,
      textAlign: TEXT_START,
      marginTop: 2,
      includeFontPadding: false,
    },
    resultsMeta: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "baseline",
      flexWrap: "wrap",
      minHeight: 48,
    },
    resultsCount: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 28,
      lineHeight: 34,
      color: theme.colors.brand.primary,
      letterSpacing: IS_RTL ? 0 : -0.5,
      includeFontPadding: false,
    },
    resultsDot: {
      fontFamily: legacyTheme.fonts.regular,
      fontSize: 18,
      lineHeight: 24,
      color: theme.colors.text.muted,
      paddingHorizontal: 4,
      includeFontPadding: false,
    },
    resultsQuery: {
      flex: 1,
      fontFamily: legacyTheme.fonts.black,
      fontSize: 18,
      lineHeight: 24,
      color: theme.colors.text.primary,
      textAlign: TEXT_START,
      includeFontPadding: false,
    },
    bar: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 4,
      height: 58,
      paddingHorizontal: 8,
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      ...theme.shadows[1],
    },
    barFocused: {
      backgroundColor: theme.colors.canvas.surface,
      borderColor: theme.colors.brand.primary,
      borderWidth: 1.5,
    },
    barIconWrap: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
    },
    barInput: {
      flex: 1,
      minWidth: 0,
      fontSize: 15,
      fontFamily: legacyTheme.fonts.semibold,
      color: theme.colors.text.primary,
      textAlign: INPUT_ALIGN,
      paddingVertical: 0,
      paddingHorizontal: 0,
      lineHeight: 22,
      includeFontPadding: false,
    },
    barClear: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: theme.colors.canvas.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    barDivider: {
      width: StyleSheet.hairlineWidth,
      height: 24,
      backgroundColor: theme.colors.border.strong,
      marginHorizontal: 4,
    },
    barFilterBtn: {
      width: 42,
      height: 42,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.colors.canvas.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.subtle,
    },
    barFilterBtnOn: {
      backgroundColor: theme.colors.text.primary,
      borderColor: theme.colors.text.primary,
    },
    filterDot: {
      position: "absolute",
      top: -2,
      end: -2,
      minWidth: 16,
      height: 16,
      borderRadius: 8,
      backgroundColor: theme.colors.brand.primary,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 3,
      borderWidth: 1.5,
      borderColor: theme.colors.canvas.surface,
    },
    filterDotText: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 9,
      lineHeight: 12,
      color: "#FFFFFF",
      includeFontPadding: false,
    },
    hintPill: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 6,
      backgroundColor: theme.colors.brand.primaryLight,
      borderRadius: kit.radius.pill,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    hintText: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 11,
      lineHeight: 16,
      color: theme.colors.brand.primary,
      includeFontPadding: false,
    },
    hlMatch: {
      color: theme.colors.brand.primary,
      fontFamily: legacyTheme.fonts.black,
      backgroundColor: theme.colors.brand.primaryLight,
    },
    body: { flex: 1, position: "relative" },
    filterPanel: {
      backgroundColor: theme.colors.canvas.surface,
      marginHorizontal: H_PAD,
      marginTop: 8,
      marginBottom: 4,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      padding: 16,
      gap: 14,
      ...theme.shadows[2],
    },
    filterPanelHeader: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      justifyContent: "space-between",
    },
    filterPanelTitle: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 8,
    },
    filterTitleText: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 14,
      lineHeight: 20,
      color: theme.colors.text.primary,
      includeFontPadding: false,
    },
    filterResetText: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 12,
      lineHeight: 18,
      color: theme.colors.status.error,
      includeFontPadding: false,
    },
    chipsRow: {
      flexDirection: flexRow(IS_RTL),
      flexWrap: "wrap",
      gap: 8,
    },
    chipsRowScroll: {
      flexDirection: flexRow(IS_RTL),
      gap: 8,
      paddingBottom: 2,
    },
    toggleRow: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 2,
    },
    toggleLeft: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 8,
    },
    toggleLabel: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 13,
      lineHeight: 19,
      color: theme.colors.text.secondary,
      includeFontPadding: false,
    },
    sw: {
      width: 42,
      height: 26,
      borderRadius: 13,
      backgroundColor: theme.colors.border.strong,
      padding: 3,
      alignItems: "flex-start",
      justifyContent: "center",
    },
    swOn: {
      backgroundColor: theme.colors.brand.primary,
      alignItems: "flex-end",
    },
    swThumb: {
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: "#FFFFFF",
      ...theme.shadows[1],
    },
    chip: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 6,
      height: 36,
      paddingHorizontal: 14,
      borderRadius: kit.radius.pill,
      backgroundColor: theme.colors.canvas.surfaceMuted,
    },
    chipOn: { backgroundColor: theme.colors.text.primary },
    chipText: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 12,
      lineHeight: 18,
      color: theme.colors.text.secondary,
      includeFontPadding: false,
    },
    chipTextOn: { color: theme.colors.text.inverse },
    chipCount: {
      minWidth: 20,
      borderRadius: kit.radius.pill,
      backgroundColor: theme.colors.canvas.surface,
      paddingHorizontal: 6,
      paddingVertical: 1,
      alignItems: "center",
    },
    chipCountOn: { backgroundColor: "rgba(255,255,255,0.18)" },
    chipCountText: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 10,
      lineHeight: 15,
      color: theme.colors.text.muted,
      includeFontPadding: false,
    },
    discovery: {
      paddingHorizontal: H_PAD,
      paddingTop: 20,
      gap: 26,
    },
    section: { gap: 12 },
    sectionHead: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      justifyContent: "space-between",
    },
    sectionHeadLeft: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 8,
    },
    sectionIconDot: {
      width: 22,
      height: 22,
      borderRadius: 7,
      backgroundColor: theme.colors.brand.primaryLight,
      alignItems: "center",
      justifyContent: "center",
    },
    sectionLabel: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 11,
      lineHeight: 16,
      color: theme.colors.text.primary,
      letterSpacing: IS_RTL ? 0 : 0.4,
      textTransform: "uppercase",
      textAlign: TEXT_START,
      includeFontPadding: false,
    },
    sectionClearBtn: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 11,
      lineHeight: 16,
      color: theme.colors.status.error,
      includeFontPadding: false,
    },
    modeRow: {
      flexDirection: flexRow(IS_RTL),
      gap: 10,
    },
    modeCardTouchable: {
      flex: 1,
      borderRadius: kit.radius.lg,
    },
    modeCard: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 18,
      paddingHorizontal: 10,
      borderRadius: kit.radius.lg,
      backgroundColor: theme.colors.canvas.surface,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      minHeight: 120,
      ...theme.shadows[1],
    },
    modeCardPressed: {
      backgroundColor: theme.colors.canvas.surfaceMuted,
    },
    modeCardPrimary: {
      backgroundColor: theme.colors.brand.primary,
      borderColor: theme.colors.brand.primary,
    },
    modeCardPrimaryPressed: { opacity: 0.88 },
    modeIconWrap: {
      width: 44,
      height: 44,
      borderRadius: 14,
      backgroundColor: theme.colors.brand.primaryLight,
      alignItems: "center",
      justifyContent: "center",
    },
    modeIconWrapPrimary: {
      backgroundColor: "rgba(255,255,255,0.16)",
    },
    modeLabel: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 12,
      lineHeight: 16,
      color: theme.colors.text.primary,
      textAlign: "center",
      includeFontPadding: false,
      marginTop: 2,
    },
    modeLabelPrimary: { color: "#FFFFFF" },
    modeSub: {
      fontFamily: legacyTheme.fonts.regular,
      fontSize: 10,
      lineHeight: 14,
      color: theme.colors.text.secondary,
      textAlign: "center",
      includeFontPadding: false,
    },
    modeSubPrimary: { color: "rgba(255,255,255,0.8)" },
    goalRowScroll: {
      flexDirection: flexRow(IS_RTL),
      gap: 12,
      paddingBottom: 4,
    },
    goalCardTouchable: {
      borderRadius: 18,
    },
    goalCard: {
      width: 136,
      paddingVertical: 14,
      paddingHorizontal: 12,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    goalCardPressed: {
      opacity: 0.85,
    },
    goalCardIconWrap: {
      width: 42,
      height: 42,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
    },
    goalCardLabel: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 11,
      lineHeight: 16,
      color: theme.colors.text.primary,
      textAlign: "center",
      includeFontPadding: false,
    },
    chipWrap: {
      flexDirection: flexRow(IS_RTL),
      flexWrap: "wrap",
      gap: 8,
    },
    chipTouchable: {
      borderRadius: kit.radius.pill,
    },
    recentChip: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 7,
      paddingHorizontal: 14,
      height: 38,
      borderRadius: kit.radius.pill,
      backgroundColor: theme.colors.canvas.surface,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
    },
    chipPressed: { backgroundColor: theme.colors.canvas.surfaceMuted },
    recentChipText: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 12,
      lineHeight: 18,
      color: theme.colors.text.secondary,
      includeFontPadding: false,
    },
    concernGrid: {
      flexDirection: flexRow(IS_RTL),
      flexWrap: "wrap",
      gap: 10,
    },
    concernTileTouchable: {
      borderRadius: kit.radius.lg,
    },
    concernTile: {
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingHorizontal: 8,
      paddingVertical: 16,
      backgroundColor: theme.colors.canvas.surface,
      borderRadius: kit.radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      ...theme.shadows[1],
    },
    concernTilePressed: {
      backgroundColor: theme.colors.canvas.surfaceMuted,
    },
    concernIconWrap: {
      width: 46,
      height: 46,
      borderRadius: 15,
      alignItems: "center",
      justifyContent: "center",
    },
    concernLabel: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 12,
      lineHeight: 16,
      color: theme.colors.text.primary,
      textAlign: "center",
      includeFontPadding: false,
    },
    trendList: { gap: 8 },
    trendPillTouchable: { borderRadius: 16 },
    trendPill: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 16,
      height: 58,
      backgroundColor: theme.colors.canvas.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      ...theme.shadows[1],
    },
    trendPillPressed: { backgroundColor: theme.colors.canvas.surfaceMuted },
    trendRankBadge: {
      width: 36,
      height: 36,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    trendRank: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 14,
      lineHeight: 20,
      textAlign: "center",
      writingDirection: "ltr",
      includeFontPadding: false,
    },
    trendTerm: {
      flex: 1,
      fontFamily: legacyTheme.fonts.semibold,
      fontSize: 14,
      lineHeight: 20,
      color: theme.colors.text.primary,
      textAlign: TEXT_START,
      includeFontPadding: false,
    },
    catGrid: {
      flexDirection: flexRow(IS_RTL),
      flexWrap: "wrap",
      gap: 8,
    },
    catCellTouchable: {
      borderRadius: 18,
    },
    catCell: {
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 14,
      paddingHorizontal: 6,
      backgroundColor: theme.colors.canvas.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      ...theme.shadows[1],
    },
    catCellPressed: {
      opacity: 0.72,
    },
    catCellIcon: {
      width: 50,
      height: 50,
      borderRadius: 16,
      backgroundColor: theme.colors.brand.primaryLight,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: `${theme.colors.brand.primary}30`,
      alignItems: "center",
      justifyContent: "center",
    },
    catCellName: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 11,
      lineHeight: 15,
      color: theme.colors.text.primary,
      textAlign: "center",
      letterSpacing: IS_RTL ? 0 : -0.1,
      minHeight: 30,
      includeFontPadding: false,
    },
    catCellCountBadge: {
      backgroundColor: theme.colors.brand.primaryLight,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    catCellCount: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 9,
      lineHeight: 13,
      color: theme.colors.brand.primary,
      includeFontPadding: false,
    },
    groupHeader: { marginBottom: 12 },
    groupChipsScroll: {
      flexDirection: flexRow(IS_RTL),
      gap: 8,
      paddingHorizontal: 2,
    },
    footerLoader: {
      paddingVertical: 16,
      alignItems: "center",
    },
    skeletonGrid: {
      flexDirection: flexRow(IS_RTL),
      flexWrap: "wrap",
      padding: 12,
      gap: 10,
    },
    skeletonCell: { width: "47%" as const },
    emptyWrap: {
      alignItems: "center",
      paddingTop: 56,
      paddingHorizontal: 24,
      gap: 12,
    },
    emptyIconRing: {
      width: 72,
      height: 72,
      borderRadius: 24,
      backgroundColor: theme.colors.canvas.surfaceMuted,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    emptyTitle: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 17,
      lineHeight: 24,
      color: theme.colors.text.primary,
      textAlign: "center",
      includeFontPadding: false,
    },
    emptyBody: {
      fontFamily: legacyTheme.fonts.regular,
      fontSize: 13,
      lineHeight: 20,
      color: theme.colors.text.secondary,
      textAlign: "center",
      maxWidth: 280,
      includeFontPadding: false,
    },
    emptyTryLabel: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 10,
      lineHeight: 15,
      color: theme.colors.text.muted,
      letterSpacing: IS_RTL ? 0 : 0.8,
      marginTop: 8,
      includeFontPadding: false,
    },
    suggOverlay: {
      position: "absolute",
      top: 4,
      start: H_PAD - 4,
      end: H_PAD - 4,
      bottom: legacyTheme.layout.tabBarHeight,
      zIndex: 100,
    },
    suggCard: {
      backgroundColor: theme.colors.canvas.surface,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      overflow: "hidden",
      flexShrink: 1,
      ...theme.shadows[3],
    },
    suggCardHeader: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border.default,
    },
    suggCardHeaderLeft: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 6,
    },
    suggCardHeaderText: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 10,
      lineHeight: 15,
      color: theme.colors.text.muted,
      letterSpacing: IS_RTL ? 0 : 0.8,
      includeFontPadding: false,
    },
    suggRowTouchable: {},
    suggRow: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border.subtle,
    },
    suggRowActive: {
      backgroundColor: theme.colors.canvas.surfaceMuted,
    },
    suggThumb: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: theme.colors.canvas.surfaceMuted,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    },
    suggName: {
      fontSize: 13,
      lineHeight: 19,
      fontFamily: legacyTheme.fonts.bold,
      color: theme.colors.text.primary,
      textAlign: TEXT_START,
      includeFontPadding: false,
    },
    suggCat: {
      fontFamily: legacyTheme.fonts.regular,
      fontSize: 10,
      lineHeight: 15,
      color: theme.colors.text.muted,
      textAlign: TEXT_START,
      marginTop: 2,
      includeFontPadding: false,
    },
    suggPrice: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 12,
      lineHeight: 18,
      color: theme.colors.text.primary,
      includeFontPadding: false,
    },
    suggOos: {
      backgroundColor: theme.colors.status.errorBg,
      borderRadius: kit.radius.pill,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    suggOosText: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 9,
      lineHeight: 14,
      color: theme.colors.status.error,
      includeFontPadding: false,
    },
    suggEmpty: {
      alignItems: "center",
      paddingVertical: 24,
      gap: 8,
    },
    suggEmptyText: {
      fontFamily: legacyTheme.fonts.regular,
      fontSize: 12,
      lineHeight: 18,
      color: theme.colors.text.muted,
      textAlign: "center",
      includeFontPadding: false,
    },
    suggShowAllTouchable: {},
    suggShowAll: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 14,
      backgroundColor: theme.colors.brand.primaryLight,
    },
    suggShowAllPressed: {
      opacity: 0.85,
    },
    suggShowAllText: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 12,
      lineHeight: 18,
      color: theme.colors.brand.primary,
      includeFontPadding: false,
    },
  });
}