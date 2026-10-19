/**
 * ProfileGuestHero — clean editorial sign-up header for unauthenticated users.
 *
 * Uses theme surface tokens (`canvas.surface`, `canvas.surfaceMuted`, `border.default`)
 * and brand primary accents so it adapts cleanly to light/dark modes and any
 * white-label merchant configuration.
 */

import React, { memo, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import Animated, { FadeInUp, ReduceMotion } from "react-native-reanimated";
import { Text as UIText, useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { theme as legacyTheme } from "@pharmacy/design-tokens";

import { AppLogo } from "@/shared/components/AppLogo";
import { PressableScale } from "@/shared/motion";
import { flexRow, isRtl, textAlignStart } from "@/utils/layout";

type IoniconsName = React.ComponentProps<typeof Ionicons>["name"];

const IS_RTL = isRtl();
const START  = textAlignStart(IS_RTL);

interface ProfileGuestHeroProps {
  insetsTop: number;
}

function getBenefits(theme: NativeTheme): { icon: IoniconsName; labelKey: string; tint: string; bg: string }[] {
  return [
    {
      icon: "bag-check-outline",
      labelKey: "profile.featureOrders",
      tint: theme.colors.brand.primary,
      bg: theme.colors.brand.primaryLight,
    },
    {
      icon: "heart-outline",
      labelKey: "profile.featureWishlist",
      tint: theme.colors.status.error,
      bg: `${theme.colors.status.error}14`,
    },
  ];
}

const enter = (delay: number) =>
  FadeInUp.duration(380).delay(delay).springify().damping(20).stiffness(220).reduceMotion(ReduceMotion.System);

export const ProfileGuestHero = memo(function ProfileGuestHero({ insetsTop }: ProfileGuestHeroProps) {
  const { theme } = useTheme();
  const s = useMemo(() => getStyles(theme), [theme]);
  const BENEFITS = useMemo(() => getBenefits(theme), [theme]);
  const router = useRouter();
  const { t }  = useTranslation();

  return (
    <View style={[s.hero, { paddingTop: Math.max(insetsTop, 8) + 20 }]}>
      {/* ── Brand badge ── */}
      <Animated.View entering={enter(40)} style={s.badgeWrap}>
        <View style={s.badge}>
          <AppLogo size="md" />
        </View>
      </Animated.View>

      {/* ── Welcome copy ── */}
      <Animated.View entering={enter(100)} style={s.copy}>
        <UIText variant="sheet-title" align="center" style={s.title}>
          {t("profile.guestTitle")}
        </UIText>
        <UIText variant="body-sm" align="center" style={s.desc}>
          {t("profile.guestDesc")}
        </UIText>
      </Animated.View>

      {/* ── CTAs ── */}
      <Animated.View entering={enter(160)} style={s.ctas}>
        {/* Primary — Create account */}
        <PressableScale
          onPress={() => router.push("/(auth)/register")}
          scaleTo={0.97}
          style={s.primary}
          accessibilityRole="button"
          accessibilityLabel={t("auth.createAccount")}>
          <View style={[s.primaryGrad, { backgroundColor: theme.colors.brand.primary }]}>
            <Ionicons name="person-add-outline" size={18} color="#FFFFFF" />
            <UIText weight="black" style={s.primaryText}>
              {t("auth.createAccount")}
            </UIText>
          </View>
        </PressableScale>

        {/* Secondary — Sign in */}
        <PressableScale
          onPress={() => router.push("/(auth)/login")}
          scaleTo={0.97}
          style={s.secondary}
          accessibilityRole="button"
          accessibilityLabel={t("auth.login")}>
          <Ionicons name="log-in-outline" size={17} color={theme.colors.text.primary} />
          <UIText weight="bold" style={s.secondaryText}>
            {t("auth.login")}
          </UIText>
        </PressableScale>
      </Animated.View>

      {/* ── Benefits ── */}
      <Animated.View entering={enter(220)} style={s.benefits}>
        <UIText variant="eyebrow" style={s.benefitsTitle}>
          {t("profile.guestBenefitsTitle")}
        </UIText>
        <View style={s.benefitsCard}>
          {BENEFITS.map((b, i) => (
            <View key={b.labelKey} style={[s.benefitRow, i > 0 && s.benefitDivider]}>
              <View style={[s.benefitIcon, { backgroundColor: b.bg }]}>
                <Ionicons name={b.icon} size={16} color={b.tint} />
              </View>
              <UIText variant="body-sm" weight="semibold" style={s.benefitLabel} numberOfLines={1}>
                {t(b.labelKey)}
              </UIText>
            </View>
          ))}
        </View>
      </Animated.View>
    </View>
  );
});

function getStyles(theme: NativeTheme) {
  return StyleSheet.create({
    hero: {
      paddingHorizontal: legacyTheme.layout.pagePaddingH,
      paddingBottom: 24,
      alignItems: "center",
      backgroundColor: theme.colors.canvas.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border.default,
    },

    badgeWrap: {
      alignItems: "center",
      justifyContent: "center",
    },
    badge: {
      width: 72,
      height: 72,
      borderRadius: 22,
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.colors.brand.primaryLight,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
    },

    copy: {
      alignItems: "center",
      gap: 6,
      marginTop: 16,
    },
    title: {
      color: theme.colors.text.primary,
      letterSpacing: IS_RTL ? 0 : -0.4,
      lineHeight: 28,
    },
    desc: {
      color: theme.colors.text.secondary,
      lineHeight: 21,
      maxWidth: 320,
    },

    ctas: {
      width: "100%",
      gap: 10,
      marginTop: 20,
    },
    primary: {
      width: "100%",
      borderRadius: 14,
      overflow: "hidden",
      ...theme.shadows[1],
    },
    primaryGrad: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      height: 52,
      borderRadius: 14,
    },
    primaryText: {
      color: "#FFFFFF",
      fontSize: 15,
      letterSpacing: IS_RTL ? 0 : 0.2,
      includeFontPadding: false,
    },
    secondary: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      width: "100%",
      height: 48,
      borderRadius: 14,
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
    },
    secondaryText: {
      color: theme.colors.text.primary,
      fontSize: 14,
      includeFontPadding: false,
    },

    benefits: {
      width: "100%",
      marginTop: 22,
      gap: 8,
    },
    benefitsTitle: {
      color: theme.colors.text.muted,
      textAlign: START,
      marginStart: 4,
    },
    benefitsCard: {
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderRadius: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.default,
      paddingHorizontal: 14,
    },
    benefitRow: {
      flexDirection: flexRow(IS_RTL),
      alignItems: "center",
      gap: 12,
      paddingVertical: 12,
    },
    benefitDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border.default,
    },
    benefitIcon: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    benefitLabel: {
      flex: 1,
      color: theme.colors.text.primary,
      textAlign: START,
      includeFontPadding: false,
    },
  });
}
