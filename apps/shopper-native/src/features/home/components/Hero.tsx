/**
 * Hero — Clean editorial V2/V4 Home header & command search experience.
 *
 * Replaces the legacy oversized dark-navy gradient block with a light-first
 * (and dark-mode adaptive) editorial surface featuring:
 *   - Personalized greeting badge & concise value proposition
 *   - Prominent tactile search command bar
 *   - Focused quick-action pills (Scan/Upload Rx when enabled by merchant,
 *     Exclusive Offers, and Order Tracking)
 */

import React, { memo, useMemo } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useTranslation } from "react-i18next";
import { Text as UIText, useTheme } from "@pharmacy/ui-native";
import { flexRow, isRtl, textAlignStart, FORWARD_CHEVRON } from "@/utils/layout";
import { useScreenLayout } from "@/utils/responsive";
import { useAuth } from "@/features/auth";
import { useMerchantConfig } from "@/config/merchantConfig";

const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);

interface HeroProps {
  onSearch: () => void;
  onScanRx: () => void;
}

export const Hero = memo(function Hero({ onSearch, onScanRx }: HeroProps) {
  const { t } = useTranslation();
  const { pagePad } = useScreenLayout();
  const { user } = useAuth();
  const { theme } = useTheme();
  const router = useRouter();
  const { features, currency } = useMerchantConfig();

  const firstName = useMemo(() => {
    const raw = user?.name ?? "";
    if (/\[(?:QA|TEST)\]|^(?:qa|test)(?:\b|[._-])/i.test(raw)) return null;
    return raw.split(" ")[0].trim() || null;
  }, [user?.name]);

  const handleOffers = () => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    router.push("/(customer)/(shop)/deals");
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.canvas.surface,
          borderBottomColor: theme.colors.border.default,
        },
      ]}
    >
      <View style={[styles.content, { paddingHorizontal: pagePad }]}>
        {/* Greeting + Editorial Headline */}
        <Animated.View entering={FadeInDown.duration(360)} style={styles.headlineBlock}>
          <View
            style={[
              styles.greetingRow,
              { flexDirection: flexRow(IS_RTL) },
            ]}
          >
            <View
              style={[
                styles.badge,
                {
                  backgroundColor: theme.colors.brand.primaryLight,
                  borderColor: `${theme.colors.brand.primary}30`,
                  flexDirection: flexRow(IS_RTL),
                },
              ]}
            >
              <View
                style={[
                  styles.badgeDot,
                  { backgroundColor: theme.colors.brand.primary },
                ]}
              />
              <UIText
                weight="bold"
                style={[styles.badgeText, { color: theme.colors.brand.primary }]}
              >
                {firstName
                  ? t("home.greeting", { name: firstName })
                  : t("home.greetingGuest")}
              </UIText>
            </View>

            {currency.freeDeliveryThreshold > 0 && (
              <View
                style={[
                  styles.trustChip,
                  {
                    backgroundColor: theme.colors.canvas.surfaceMuted,
                    flexDirection: flexRow(IS_RTL),
                  },
                ]}
              >
                <Ionicons
                  name="shield-checkmark-outline"
                  size={12}
                  color={theme.colors.text.secondary}
                />
                <UIText
                  weight="semibold"
                  style={[styles.trustText, { color: theme.colors.text.secondary }]}
                >
                  {t("onboarding.featureGenuine", "100% Genuine")}
                </UIText>
              </View>
            )}
          </View>

          <UIText
            variant="h2"
            style={[
              styles.title,
              {
                color: theme.colors.text.primary,
                textAlign: TEXT_START,
              },
            ]}
          >
            {t("home.heroTaglineTitle")}
          </UIText>
          <UIText
            variant="body-sm"
            style={{
              color: theme.colors.text.secondary,
              textAlign: TEXT_START,
            }}
          >
            {t("home.heroTaglineSub")}
          </UIText>
        </Animated.View>

        {/* Elevated Command Search Bar */}
        <Animated.View entering={FadeInDown.duration(380).delay(50)}>
          <Pressable
            onPress={onSearch}
            accessibilityRole="search"
            accessibilityLabel={t("search.placeholder")}
            style={({ pressed }) => [
              styles.searchBox,
              {
                backgroundColor: theme.colors.canvas.surfaceMuted,
                borderColor: theme.colors.border.default,
              },
              pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] },
            ]}
          >
            <View style={[styles.searchInner, { flexDirection: flexRow(IS_RTL) }]}>
              <View
                style={[
                  styles.searchIconCircle,
                  { backgroundColor: theme.colors.brand.primary },
                ]}
              >
                <Ionicons name="search" size={16} color="#FFFFFF" />
              </View>
              <UIText
                numberOfLines={1}
                style={[
                  styles.searchPlaceholder,
                  {
                    color: theme.colors.text.secondary,
                    textAlign: TEXT_START,
                  },
                ]}
              >
                {t("search.placeholder")}
              </UIText>
              <View
                style={[
                  styles.searchHintPill,
                  {
                    backgroundColor: theme.colors.canvas.surface,
                    borderColor: theme.colors.border.subtle,
                  },
                ]}
              >
                <Ionicons
                  name="options-outline"
                  size={15}
                  color={theme.colors.text.secondary}
                />
              </View>
            </View>
          </Pressable>
        </Animated.View>

        {/* Quick Action Strip */}
        <Animated.View
          entering={FadeInDown.duration(400).delay(90)}
          style={[styles.quickRow, { flexDirection: flexRow(IS_RTL) }]}
        >
          {features.enablePrescriptions && (
            <Pressable
              onPress={onScanRx}
              accessibilityRole="button"
              accessibilityLabel={t("home.qaScanLabel", "Scan Rx")}
              style={({ pressed }) => [
                styles.quickCard,
                {
                  backgroundColor: theme.colors.brand.primaryLight,
                  borderColor: `${theme.colors.brand.primary}35`,
                  flexDirection: flexRow(IS_RTL),
                },
                pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
              ]}
            >
              <View
                style={[
                  styles.quickIconWell,
                  { backgroundColor: theme.colors.brand.primary },
                ]}
              >
                <Ionicons name="document-text-outline" size={16} color="#FFFFFF" />
              </View>
              <View style={styles.quickTextCol}>
                <UIText
                  weight="extrabold"
                  numberOfLines={1}
                  style={{
                    fontSize: 12.5,
                    lineHeight: 16,
                    color: theme.colors.text.primary,
                    textAlign: TEXT_START,
                  }}
                >
                  {t("home.qaScanLabel", "Scan Rx")}
                </UIText>
                <UIText
                  numberOfLines={1}
                  style={{
                    fontSize: 10.5,
                    lineHeight: 14,
                    color: theme.colors.text.secondary,
                    textAlign: TEXT_START,
                  }}
                >
                  {t("prescriptions.title", "Prescriptions")}
                </UIText>
              </View>
              <Ionicons
                name={FORWARD_CHEVRON}
                size={15}
                color={theme.colors.brand.primary}
              />
            </Pressable>
          )}

          <Pressable
            onPress={handleOffers}
            accessibilityRole="button"
            accessibilityLabel={t("offers.title", "Exclusive Offers")}
            style={({ pressed }) => [
              styles.quickCard,
              {
                backgroundColor: theme.colors.canvas.surfaceMuted,
                borderColor: theme.colors.border.default,
                flexDirection: flexRow(IS_RTL),
              },
              pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
            ]}
          >
            <View
              style={[
                styles.quickIconWell,
                { backgroundColor: `${theme.colors.brand.accent}1F` },
              ]}
            >
              <Ionicons
                name="pricetag-outline"
                size={16}
                color={theme.colors.brand.accent}
              />
            </View>
            <View style={styles.quickTextCol}>
              <UIText
                weight="extrabold"
                numberOfLines={1}
                style={{
                  fontSize: 12.5,
                  lineHeight: 16,
                  color: theme.colors.text.primary,
                  textAlign: TEXT_START,
                }}
              >
                {t("offers.title", "Exclusive Offers")}
              </UIText>
              <UIText
                numberOfLines={1}
                style={{
                  fontSize: 10.5,
                  lineHeight: 14,
                  color: theme.colors.text.secondary,
                  textAlign: TEXT_START,
                }}
              >
                {t("home.flashShopNow", "Shop Now")}
              </UIText>
            </View>
            <Ionicons
              name={FORWARD_CHEVRON}
              size={15}
              color={theme.colors.text.muted}
            />
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: "100%",
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    borderBottomWidth: 1,
  },
  content: {
    paddingTop: 14,
    paddingBottom: 18,
    gap: 14,
  },
  headlineBlock: {
    gap: 6,
  },
  greetingRow: {
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 2,
  },
  badge: {
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeText: {
    fontSize: 11,
    lineHeight: 15,
  },
  trustChip: {
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 9999,
  },
  trustText: {
    fontSize: 10.5,
    lineHeight: 14,
  },
  title: {
    letterSpacing: IS_RTL ? 0 : -0.4,
  },
  searchBox: {
    height: 50,
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: "center",
  },
  searchInner: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 10,
    gap: 10,
  },
  searchIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  searchPlaceholder: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 18,
  },
  searchHintPill: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  quickRow: {
    gap: 10,
  },
  quickCard: {
    flex: 1,
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  quickIconWell: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  quickTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
});
