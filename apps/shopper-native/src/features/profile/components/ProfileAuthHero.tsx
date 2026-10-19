/**
 * ProfileAuthHero — clean editorial header for authenticated users.
 *
 * Uses theme surface tokens (`canvas.surface`, `canvas.surfaceMuted`, `border.default`)
 * and brand primary accents so it adapts cleanly to light/dark modes and any
 * white-label merchant configuration.
 */

import React, { memo, useCallback, useMemo } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import * as Haptics from "expo-haptics";
import { Text as UIText, useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { theme as legacyTheme } from "@pharmacy/design-tokens";

import { displayNameFromEmail } from "@/utils/displayName";
import { flexRow, isRtl, textAlignStart, FORWARD_CHEVRON } from "@/utils/layout";
import { formatPrice } from "@/utils/format";

const PRESS_SPRING = { damping: 18, stiffness: 360, mass: 0.7 } as const;
const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);

type IoniconsName = React.ComponentProps<typeof Ionicons>["name"];

interface HeroUser {
  name?:      string | null;
  email:      string;
  avatarUrl?: string;
}

interface LastOrder {
  id:     string;
  items:  readonly unknown[];
  total:  number;
}

interface ProfileAuthHeroProps {
  user:          HeroUser;
  orderCount:    number;
  wishlistCount: number;
  cartCount:     number;
  lastOrder:     LastOrder | null;
  insetsTop:     number;
}

// ─── StatPill — Reanimated UI-thread scale ────────────────────────────────────

const StatPill = memo(function StatPill({
  value, label, icon, accent, onPress, styles,
}: {
  value:   string | number;
  label:   string;
  icon:    IoniconsName;
  accent:  string;
  onPress: () => void;
  styles:  ReturnType<typeof getHeroStyles>;
}) {
  const scale = useSharedValue(1);
  const anim  = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const handleIn    = useCallback(() => { scale.value = withSpring(0.97, PRESS_SPRING); }, [scale]);
  const handleOut   = useCallback(() => { scale.value = withSpring(1,   PRESS_SPRING); }, [scale]);
  const handlePress = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    onPress();
  }, [onPress]);

  return (
    <Pressable
      onPress={handlePress}
      onPressIn={handleIn}
      onPressOut={handleOut}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      style={styles.statCol}>
      <Animated.View style={[styles.statInner, anim]}>
        <View
          style={[
            styles.statIconWrap,
            { backgroundColor: `${accent}14`, borderColor: `${accent}26` },
          ]}
        >
          <Ionicons name={icon} size={15} color={accent} />
        </View>
        <UIText variant="card-title" weight="black" style={styles.statValue}>
          {value}
        </UIText>
        <UIText variant="eyebrow" color="tertiary" numberOfLines={1}>
          {label}
        </UIText>
      </Animated.View>
    </Pressable>
  );
});

// ─── QuickActionTile — Reanimated UI-thread scale ─────────────────────────────

interface TileProps {
  icon:     IoniconsName;
  labelKey: string;
  accent:   string;
  route:    string;
  onPress:  (route: string) => void;
}

const QuickActionTile = memo(function QuickActionTile({
  icon, labelKey, accent, route, onPress, styles,
}: TileProps & { styles: ReturnType<typeof getHeroStyles> }) {
  const { t } = useTranslation();
  const scale = useSharedValue(1);
  const anim  = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const handleIn    = useCallback(() => { scale.value = withSpring(0.95, PRESS_SPRING); }, [scale]);
  const handleOut   = useCallback(() => { scale.value = withSpring(1,    PRESS_SPRING); }, [scale]);
  const handlePress = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    onPress(route);
  }, [route, onPress]);

  return (
    <Pressable
      onPress={handlePress}
      onPressIn={handleIn}
      onPressOut={handleOut}
      accessibilityRole="button"
      accessibilityLabel={t(labelKey)}
      style={styles.quickGridItem}>
      <Animated.View style={anim}>
        <View
          style={[
            styles.quickGridIconWrap,
            { backgroundColor: `${accent}14`, borderColor: `${accent}28` },
          ]}
        >
          <Ionicons name={icon} size={22} color={accent} />
        </View>
      </Animated.View>
      <UIText variant="caption" weight="bold" align="center" color="secondary" numberOfLines={1}>
        {t(labelKey)}
      </UIText>
    </Pressable>
  );
});

function getQuickActions(theme: NativeTheme) {
  return [
    {
      icon:     "bag-handle-outline" as IoniconsName,
      labelKey: "profile.myOrders",
      accent:   theme.colors.brand.primary,
      route:    "/orders",
    },
    {
      icon:     "heart-outline" as IoniconsName,
      labelKey: "profile.wishlist",
      accent:   theme.colors.status.error,
      route:    "/favorites",
    },
    {
      icon:     "pricetag-outline" as IoniconsName,
      labelKey: "profile.offers",
      accent:   theme.colors.tertiary.base,
      route:    "/(customer)/(shop)/deals",
    },
    {
      icon:     "location-outline" as IoniconsName,
      labelKey: "profile.addresses",
      accent:   theme.colors.status.warning,
      route:    "/addresses",
    },
  ] as const;
}

// ─── ProfileAuthHero ──────────────────────────────────────────────────────────

export const ProfileAuthHero = memo(function ProfileAuthHero({
  user,
  orderCount,
  wishlistCount,
  cartCount,
  lastOrder,
  insetsTop,
}: ProfileAuthHeroProps) {
  const { theme } = useTheme();
  const styles = useMemo(() => getHeroStyles(theme), [theme]);
  const QUICK_ACTIONS = useMemo(() => getQuickActions(theme), [theme]);
  const router = useRouter();
  const { t, i18n } = useTranslation();

  const goCart     = useCallback(() => router.push("/(customer)/(tabs)/cart"),   [router]);
  const goSettings = useCallback(() => router.push("/notifications"),            [router]);
  const goOrders   = useCallback(() => router.push("/orders"),                   [router]);
  const goWishlist = useCallback(() => router.push("/favorites"),                [router]);
  const goEdit     = useCallback(() => router.push("/edit-profile"),             [router]);

  const goRoute = useCallback(
    (route: string) => router.push(route as Parameters<typeof router.push>[0]),
    [router],
  );

  return (
    <View>
      <View style={[styles.hero, { paddingTop: Math.max(insetsTop, 8) + 10 }]}>
        {/* Top bar — title + cart + settings */}
        <View style={[styles.heroTopBar, { flexDirection: flexRow(IS_RTL) }]}>
          <UIText variant="eyebrow" style={styles.heroPageLabel}>
            {t("profile.title")}
          </UIText>
          <View style={[styles.topActions, { flexDirection: flexRow(IS_RTL) }]}>
            <Pressable
              onPress={goCart}
              accessibilityRole="button"
              accessibilityLabel={t("tabs.cart")}
              style={styles.heroIconBtn}>
              <Ionicons name="bag-outline" size={18} color={theme.colors.text.primary} />
              {cartCount > 0 && (
                <View style={styles.heroIconBadge}>
                  <UIText variant="eyebrow" style={styles.heroIconBadgeText}>
                    {cartCount > 9 ? "9+" : cartCount}
                  </UIText>
                </View>
              )}
            </Pressable>
            <Pressable
              onPress={goSettings}
              accessibilityRole="button"
              accessibilityLabel={t("profile.settings")}
              style={styles.heroIconBtn}>
              <Ionicons name="notifications-outline" size={18} color={theme.colors.text.primary} />
            </Pressable>
          </View>
        </View>

        {/* Avatar + identity */}
        <View style={[styles.heroIdentity, { flexDirection: flexRow(IS_RTL) }]}>
          <Pressable
            onPress={goEdit}
            accessibilityRole="button"
            accessibilityLabel={t("profile.menuEditProfile", "Edit Profile")}
            style={styles.avatarContainer}
          >
            {user.avatarUrl ? (
              <Image
                source={{ uri: user.avatarUrl }}
                style={styles.avatar}
                contentFit="cover"
                transition={150}
              />
            ) : (
              <View style={styles.avatar}>
                <UIText style={styles.avatarLetter}>
                  {(user.name ?? user.email)?.[0]?.toUpperCase() ?? "U"}
                </UIText>
              </View>
            )}
            <View style={styles.avatarEditBadge}>
              <Ionicons name="pencil" size={11} color="#FFFFFF" />
            </View>
          </Pressable>

          <View style={styles.heroIdentityCol}>
            <UIText
              variant="sheet-title"
              numberOfLines={1}
              style={[styles.userName, { textAlign: TEXT_START }]}
            >
              {user.name ?? displayNameFromEmail(user.email) ?? t("profile.userFallback")}
            </UIText>
            <UIText
              variant="body-sm"
              numberOfLines={1}
              style={{ color: theme.colors.text.secondary, textAlign: TEXT_START }}
            >
              {user.email}
            </UIText>
          </View>
        </View>

        {/* Stats row inside editorial surface */}
        <View style={[styles.statsCard, { flexDirection: flexRow(IS_RTL) }]}>
          <StatPill
            styles={styles}
            value={orderCount}
            label={t("profile.statOrders")}
            icon="bag-handle-outline"
            accent={theme.colors.brand.primary}
            onPress={goOrders}
          />
          <View style={styles.statDivider} />
          <StatPill
            styles={styles}
            value={wishlistCount}
            label={t("profile.statWishlist")}
            icon="heart-outline"
            accent={theme.colors.status.error}
            onPress={goWishlist}
          />
          <View style={styles.statDivider} />
          <StatPill
            styles={styles}
            value={cartCount}
            label={t("profile.statCart")}
            icon="cart-outline"
            accent={theme.colors.status.warning}
            onPress={goCart}
          />
        </View>
      </View>

      {/* Last order quick-peek */}
      {lastOrder && (
        <View style={styles.quickCardWrap}>
          <Pressable onPress={goOrders} style={{ borderRadius: 16 }}>
            {({ pressed }) => (
              <View
                style={[
                  styles.quickCard,
                  { flexDirection: flexRow(IS_RTL) },
                  pressed && { opacity: 0.88 },
                ]}
              >
                <View style={styles.quickCardIcon}>
                  <Ionicons name="bag-handle" size={18} color={theme.colors.brand.primary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: flexRow(IS_RTL), alignItems: "center", gap: 6 }}>
                    <UIText variant="body-sm" weight="bold" align={TEXT_START}>
                      {t("profile.lastOrderCard")}
                    </UIText>
                    <View style={styles.statusDot} />
                  </View>
                  <UIText
                    variant="caption"
                    color="tertiary"
                    align={TEXT_START}
                    style={styles.quickCardSub}
                    numberOfLines={1}
                  >
                    #{lastOrder.id.slice(-6)}{"  "}•{"  "}
                    {t("orders.items", { count: lastOrder.items.length })}{"  "}•{"  "}
                    {formatPrice(lastOrder.total, i18n.language === "en" ? "en" : "ar")}
                  </UIText>
                </View>
                <Ionicons name={FORWARD_CHEVRON} size={16} color={theme.colors.text.muted} />
              </View>
            )}
          </Pressable>
        </View>
      )}

      {/* Quick action grid */}
      <View style={[styles.quickGrid, { flexDirection: flexRow(IS_RTL) }]}>
        {QUICK_ACTIONS.map((a) => (
          <QuickActionTile
            styles={styles}
            key={a.route}
            icon={a.icon}
            labelKey={a.labelKey}
            accent={a.accent}
            route={a.route}
            onPress={goRoute}
          />
        ))}
      </View>
    </View>
  );
});

function getHeroStyles(theme: NativeTheme) {
  return StyleSheet.create({
    hero: {
      paddingHorizontal: legacyTheme.layout.pagePaddingH,
      paddingBottom: 20,
      backgroundColor: theme.colors.canvas.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border.default,
    },
    heroTopBar: {
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 18,
    },
    heroPageLabel: {
      color: theme.colors.brand.primary,
      letterSpacing: IS_RTL ? 0 : 0.6,
    },
    topActions: {
      alignItems: "center",
      gap: 8,
    },
    heroIconBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.default,
      alignItems: "center",
      justifyContent: "center",
      position: "relative",
    },
    heroIconBadge: {
      position: "absolute",
      top: -3,
      end: -3,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: 9,
      backgroundColor: theme.colors.brand.primary,
      borderWidth: 2,
      borderColor: theme.colors.canvas.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    heroIconBadgeText: {
      color: "#FFFFFF",
      fontSize: 10,
      lineHeight: 12,
      fontFamily: legacyTheme.fonts.extrabold,
      includeFontPadding: false,
    },
    heroIdentity: {
      alignItems: "center",
      gap: 16,
      marginBottom: 18,
    },
    avatarContainer: {
      position: "relative",
    },
    avatar: {
      width: 68,
      height: 68,
      borderRadius: 22,
      backgroundColor: theme.colors.brand.primaryLight,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarLetter: {
      fontSize: 28,
      fontFamily: legacyTheme.fonts.black,
      color: theme.colors.brand.primary,
      includeFontPadding: false,
      lineHeight: 34,
    },
    avatarEditBadge: {
      position: "absolute",
      bottom: -2,
      end: -2,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: theme.colors.brand.primary,
      borderWidth: 2,
      borderColor: theme.colors.canvas.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    heroIdentityCol: {
      flex: 1,
      minWidth: 0,
      gap: 4,
    },
    userName: {
      color: theme.colors.text.primary,
      letterSpacing: IS_RTL ? 0 : -0.3,
    },
    statsCard: {
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderRadius: 18,
      paddingVertical: 14,
      paddingHorizontal: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.default,
    },
    statCol: {
      flex: 1,
      alignItems: "center",
    },
    statInner: {
      alignItems: "center",
      gap: 4,
    },
    statIconWrap: {
      width: 34,
      height: 34,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: StyleSheet.hairlineWidth,
    },
    statDivider: {
      width: StyleSheet.hairlineWidth,
      backgroundColor: theme.colors.border.default,
      marginVertical: 6,
    },
    statValue: {
      color: theme.colors.text.primary,
      letterSpacing: IS_RTL ? 0 : -0.3,
    },
    quickCardWrap: {
      paddingHorizontal: legacyTheme.layout.pagePaddingH,
      marginTop: 16,
    },
    quickCard: {
      alignItems: "center",
      gap: 12,
      backgroundColor: theme.colors.canvas.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      ...theme.shadows[1],
    },
    quickCardIcon: {
      width: 42,
      height: 42,
      borderRadius: 12,
      backgroundColor: theme.colors.brand.primaryLight,
      alignItems: "center",
      justifyContent: "center",
    },
    quickCardSub: {
      marginTop: 2,
      letterSpacing: 0,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: theme.colors.status.success,
    },
    quickGrid: {
      gap: 10,
      paddingHorizontal: legacyTheme.layout.pagePaddingH,
      marginTop: 16,
    },
    quickGridItem: {
      flex: 1,
      backgroundColor: theme.colors.canvas.surface,
      borderRadius: 16,
      paddingVertical: 16,
      paddingHorizontal: 8,
      alignItems: "center",
      gap: 10,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      ...theme.shadows[1],
    },
    quickGridIconWrap: {
      width: 48,
      height: 48,
      borderRadius: 15,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: StyleSheet.hairlineWidth,
    },
  });
}
