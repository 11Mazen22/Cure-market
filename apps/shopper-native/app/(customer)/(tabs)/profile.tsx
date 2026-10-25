import React, { memo, useCallback, useMemo, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { useTranslation } from "react-i18next";
import { Text as UIText, useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { theme as legacyTheme } from "@pharmacy/design-tokens";

import { useAuth } from "@/features/auth";
import { useCartStore } from "@/stores/cart";
import { useWishlistStore } from "@/stores/wishlist";
import { useOrderStore } from "@/stores/orders";
import { useAppLanguage } from "@/i18n/LanguageProvider";
import { ProfileAuthHero } from "@/features/profile/components/ProfileAuthHero";
import { ProfileGuestHero } from "@/features/profile/components/ProfileGuestHero";
import { useThemePickerStore } from "@/features/profile/components/ThemePickerSheet";
import { flexRow, isRtl, textAlignStart, FORWARD_CHEVRON } from "@/utils/layout";
import { useTabSwipeGesture } from "@/shared/navigation/useTabSwipeGesture";
import {
  useMerchantConfig,
  getWhatsAppUrl,
  getSupportPhoneUrl,
  getMerchantBrandName,
} from "@/config/merchantConfig";

const RTL = isRtl();
const TA = textAlignStart(RTL);
const SP = { damping: 22, stiffness: 420 } as const;

const SectionLabel = memo(function SectionLabel({
  icon,
  label,
  accent,
  styles,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  accent?: string;
  styles: ReturnType<typeof getStyles>;
}) {
  const { theme } = useTheme();
  const ac = accent ?? theme.colors.brand.primary;
  return (
    <View style={[styles.slRow, { flexDirection: flexRow(RTL) }]}>
      <View style={[styles.slBadge, { backgroundColor: `${ac}14`, borderColor: `${ac}28` }]}>
        <Ionicons name={icon} size={15} color={ac} />
      </View>
      <UIText style={[styles.slLbl, { color: ac, textAlign: TA }]}>{label}</UIText>
    </View>
  );
});

const MenuRow = memo(function MenuRow({
  icon,
  label,
  subtitle,
  onPress,
  badge,
  color,
  danger,
  last,
  styles,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  subtitle?: string;
  onPress: () => void;
  badge?: number | string;
  color?: string;
  danger?: boolean;
  last?: boolean;
  styles: ReturnType<typeof getStyles>;
}) {
  const { theme } = useTheme();
  const ic = danger ? theme.colors.status.error : (color ?? theme.colors.brand.primary);
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Pressable
      onPress={() => {
        if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      onPressIn={() => {
        scale.value = withSpring(0.985, SP);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, SP);
      }}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${label}, ${subtitle}` : label}
    >
      <Animated.View style={[styles.mrRow, !last && styles.mrSep, anim]}>
        <View
          style={[
            styles.mrTile,
            {
              backgroundColor: danger ? `${theme.colors.status.error}1A` : `${ic}14`,
              borderColor: danger ? `${theme.colors.status.error}38` : `${ic}26`,
            },
          ]}
        >
          <Ionicons name={icon} size={20} color={ic} />
        </View>
        <View style={styles.mrGrp}>
          <UIText
            weight="bold"
            style={[styles.mrLbl, danger && { color: theme.colors.status.error }]}
            numberOfLines={1}
          >
            {label}
          </UIText>
          {subtitle && (
            <UIText weight="semibold" style={styles.mrSub} numberOfLines={1}>
              {subtitle}
            </UIText>
          )}
        </View>
        <View style={styles.mrEnd}>
          {badge != null && (
            <View style={[styles.mrPill, danger && styles.mrPillD]}>
              <UIText
                weight="black"
                style={[
                  styles.mrPillT,
                  { color: danger ? theme.colors.status.error : theme.colors.brand.primary },
                ]}
              >
                {badge}
              </UIText>
            </View>
          )}
          <View style={styles.mrChv}>
            <Ionicons name={FORWARD_CHEVRON} size={14} color={theme.colors.text.muted} />
          </View>
        </View>
      </Animated.View>
    </Pressable>
  );
});

export default function ProfileScreen() {
  const { theme, isDark, preference: themeMode } = useTheme();
  const styles = useMemo(() => getStyles(theme), [theme]);
  const { gesture, animatedStyle } = useTabSwipeGesture("profile");
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { language, setLanguage } = useAppLanguage();
  const { user, signOut } = useAuth();
  const merchant = useMerchantConfig();
  const cartCount = useCartStore((s) => s.itemCount());
  const wishlistCount = useWishlistStore((s) => s.items.length);
  const orders = useOrderStore((s) => s.orders);
  const [signingOut, setSigningOut] = useState(false);
  const orderCount = useMemo(() => orders.length, [orders]);

  const go = useCallback((p: string) => () => router.push(p as never), [router]);

  const callWhatsApp = useCallback(() => {
    const msg =
      language === "en"
        ? "Hello, I need help with a product or order."
        : "مرحباً، أحتاج مساعدة بخصوص منتج أو طلب معين.";
    const url = getWhatsAppUrl(msg, merchant.contact);
    if (url) void Linking.openURL(url).catch(() => {});
  }, [language, merchant.contact]);

  const callPhone = useCallback(() => {
    const url = getSupportPhoneUrl(merchant.contact);
    if (url) void Linking.openURL(url).catch(() => {});
  }, [merchant.contact]);

  const toggleLanguage = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    void setLanguage(language === "ar" ? "en" : "ar");
  }, [language, setLanguage]);

  const handleSignOut = useCallback(async () => {
    if (Platform.OS !== "web") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    }
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  }, [signOut]);

  const brandName = getMerchantBrandName(language === "en" ? "en" : "ar", merchant);

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.screen, animatedStyle]}>
        <StatusBar style={isDark ? "light" : "dark"} />
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: legacyTheme.layout.tabBarHeight + 32 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {user ? (
            <ProfileAuthHero
              user={user}
              orderCount={orderCount}
              wishlistCount={wishlistCount}
              cartCount={cartCount}
              lastOrder={orders[0] ?? null}
              insetsTop={insets.top}
            />
          ) : (
            <ProfileGuestHero insetsTop={insets.top} />
          )}

          <View style={styles.sec}>
            <SectionLabel
              icon="person-outline"
              label={t("profile.sectionAccount")}
              styles={styles}
            />
            <View style={styles.card}>
              {user && (
                <MenuRow
                  icon="create-outline"
                  color={theme.colors.brand.primary}
                  label={t("profile.menuEditProfile")}
                  subtitle={t("profile.menuEditProfileSubtitle")}
                  onPress={go("/edit-profile")}
                  styles={styles}
                />
              )}
              {user && (
                <MenuRow
                  icon="lock-closed-outline"
                  color={theme.colors.text.secondary}
                  label={t("profile.menuSecurity")}
                  subtitle={t("profile.menuSecuritySubtitle")}
                  onPress={go("/change-password")}
                  styles={styles}
                />
              )}
              <MenuRow
                icon="language-outline"
                color={theme.colors.brand.primary}
                label={t("language.label")}
                subtitle={language === "ar" ? t("language.en") : t("language.ar")}
                onPress={toggleLanguage}
                styles={styles}
              />
              <MenuRow
                icon="notifications-outline"
                color={theme.colors.status.warning}
                label={t("profile.notifications")}
                subtitle={t("profile.notificationsSubtitle")}
                onPress={go("/(customer)/(account)/notifications")}
                last
                styles={styles}
              />
            </View>
          </View>

          <View style={styles.sec}>
            <SectionLabel
              icon="cube-outline"
              label={t("profile.sectionDelivery")}
              accent={theme.colors.status.success}
              styles={styles}
            />
            <View style={styles.card}>
              <MenuRow
                icon="location-outline"
                color={theme.colors.status.success}
                label={t("profile.menuAddresses")}
                subtitle={t("profile.menuAddressesSubtitle")}
                onPress={go("/(customer)/(account)/addresses")}
                styles={styles}
              />
              <MenuRow
                icon="card-outline"
                color={theme.colors.tertiary.base}
                label={t("profile.menuPayment")}
                subtitle={t("profile.menuPaymentSubtitle")}
                onPress={go("/(customer)/(account)/payment")}
                last
                styles={styles}
              />
            </View>
          </View>

          <View style={styles.sec}>
            <SectionLabel
              icon="bag-handle-outline"
              label={t("profile.sectionOrders")}
              styles={styles}
            />
            <View style={styles.card}>
              <MenuRow
                icon="receipt-outline"
                color={theme.colors.brand.primary}
                label={t("profile.orderHistory")}
                onPress={() => router.push("/(customer)/(account)/orders")}
                last={!merchant.features.enablePrescriptions}
                styles={styles}
              />
              {merchant.features.enablePrescriptions && (
                <MenuRow
                  icon="document-text-outline"
                  color={theme.colors.status.success}
                  label={t("prescriptions.title")}
                  subtitle={t("prescriptions.emptyDesc")}
                  onPress={go("/(customer)/prescriptions")}
                  styles={styles}
                />
              )}
              <MenuRow
                icon="medkit-outline"
                color={theme.colors.brand.primary}
                label={language === "ar" ? "طلب توفير دواء (دفتر النواقص)" : "Medicine Availability Request"}
                subtitle={
                  language === "ar"
                    ? "اطلب الأدوية غير المتوفرة وسنبادر بتوفيرها لك"
                    : "Request out-of-stock or hard-to-find medications"
                }
                onPress={go("/(customer)/special-orders")}
                last
                styles={styles}
              />
            </View>
          </View>

          <View style={styles.sec}>
            <SectionLabel
              icon="settings-outline"
              label={t("profile.sectionPreferences")}
              accent={theme.colors.text.secondary}
              styles={styles}
            />
            <View style={styles.card}>
              <MenuRow
                icon="moon-outline"
                color={theme.colors.tertiary.base}
                label={t("profile.theme")}
                subtitle={
                  themeMode === "dark"
                    ? t("profile.themeDark")
                    : themeMode === "light"
                    ? t("profile.themeLight")
                    : t("profile.themeSystem")
                }
                onPress={() => useThemePickerStore.getState().show()}
                last
                styles={styles}
              />
            </View>
          </View>

          <View style={styles.sec}>
            <SectionLabel
              icon="headset-outline"
              label={t("profile.sectionSupport")}
              accent={theme.colors.status.success}
              styles={styles}
            />
            <View style={styles.card}>
              {Boolean(merchant.contact.whatsappNumber) && (
                <MenuRow
                  icon="logo-whatsapp"
                  color={theme.colors.status.success}
                  label={t("profile.whatsapp")}
                  subtitle={t("profile.whatsappSubtitle")}
                  onPress={callWhatsApp}
                  styles={styles}
                />
              )}
              {Boolean(merchant.contact.supportPhone) && (
                <MenuRow
                  icon="call-outline"
                  color={theme.colors.brand.primary}
                  label={t("profile.callUs")}
                  subtitle={merchant.contact.supportPhone}
                  onPress={callPhone}
                  styles={styles}
                />
              )}
              {merchant.features.enableAiAssistant && (
                <MenuRow
                  icon="sparkles-outline"
                  color={theme.colors.brand.primary}
                  label={t("assistant.title")}
                  subtitle={t("assistant.subtitle")}
                  onPress={go("/(customer)/assistant")}
                  styles={styles}
                />
              )}
              <MenuRow
                icon="help-circle-outline"
                color={theme.colors.tertiary.base}
                label={t("profile.faq")}
                onPress={go("/(customer)/(info)/faq")}
                last={!merchant.features.enableDriverApplication}
                styles={styles}
              />
              {merchant.features.enableDriverApplication && (
                <MenuRow
                  icon="bicycle-outline"
                  color={theme.colors.brand.primary}
                  label={t("profile.menuBecomeDriver")}
                  subtitle={t("profile.menuBecomeDriverSubtitle")}
                  onPress={go("/driver-application")}
                  last
                  styles={styles}
                />
              )}
            </View>
          </View>

          <View style={styles.sec}>
            <SectionLabel
              icon="document-text-outline"
              label={t("profile.sectionLegal")}
              styles={styles}
            />
            <View style={styles.card}>
              <MenuRow
                icon="business-outline"
                color={theme.colors.brand.primary}
                label={t("profile.aboutPharmacy")}
                onPress={go("/(customer)/(info)/about")}
                styles={styles}
              />
              <MenuRow
                icon="shield-checkmark-outline"
                color={theme.colors.status.success}
                label={t("profile.privacy")}
                onPress={go("/(customer)/(info)/privacy")}
                styles={styles}
              />
              <MenuRow
                icon="document-text-outline"
                color={theme.colors.text.secondary}
                label={t("profile.terms")}
                onPress={go("/(customer)/(info)/terms")}
                last
                styles={styles}
              />
            </View>
          </View>

          {user && (
            <View style={[styles.card, { marginTop: 28 }]}>
              <MenuRow
                icon="log-out-outline"
                label={signingOut ? t("common.loading") : t("profile.logout")}
                subtitle={t("profile.logoutSubtitle")}
                onPress={() => {
                  if (!signingOut) void handleSignOut();
                }}
                danger
                last
                styles={styles}
              />
            </View>
          )}

          <View style={styles.foot}>
            <View style={[styles.fPill, { flexDirection: flexRow(RTL) }]}>
              <Ionicons name="shield-checkmark" size={12} color={theme.colors.brand.primary} />
              <UIText style={styles.fBrand}>{brandName}</UIText>
            </View>
            <UIText style={styles.fVer}>{t("profile.version", { ver: "1.0.0" })}</UIText>
          </View>
        </ScrollView>
      </Animated.View>
    </GestureDetector>
  );
}

function getStyles(theme: NativeTheme) {
  return StyleSheet.create({
    slRow: {
      alignItems: "center",
      gap: 10,
      paddingHorizontal: legacyTheme.layout.pagePaddingH,
      marginBottom: 12,
    },
    slBadge: {
      width: 32,
      height: 32,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
    },
    slLbl: {
      fontFamily: legacyTheme.fonts.black,
      fontSize: 13,
      lineHeight: 18,
      letterSpacing: RTL ? 0 : 0.3,
      includeFontPadding: false,
    },

    mrRow: {
      flexDirection: flexRow(RTL),
      alignItems: "center",
      paddingVertical: 14,
      paddingHorizontal: 16,
      backgroundColor: theme.colors.canvas.surface,
      gap: 14,
      minHeight: 56,
    },
    mrSep: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border.default,
    },
    mrTile: {
      width: 44,
      height: 44,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      flexShrink: 0,
    },
    mrGrp: {
      flex: 1,
      minWidth: 0,
      gap: 2,
      justifyContent: "center",
      flexShrink: 1,
    },
    mrLbl: {
      fontSize: 14,
      lineHeight: 20,
      color: theme.colors.text.primary,
      letterSpacing: RTL ? 0 : -0.1,
      textAlign: TA,
      includeFontPadding: false,
    },
    mrSub: {
      fontSize: 11,
      lineHeight: 16,
      color: theme.colors.text.muted,
      textAlign: TA,
      letterSpacing: RTL ? 0 : 0.1,
      includeFontPadding: false,
    },
    mrEnd: {
      flexDirection: flexRow(RTL),
      alignItems: "center",
      gap: 8,
      flexShrink: 0,
    },
    mrChv: {
      width: 22,
      height: 22,
      alignItems: "center",
      justifyContent: "center",
    },
    mrPill: {
      minWidth: 26,
      height: 24,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 8,
      backgroundColor: theme.colors.brand.primaryLight,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
    },
    mrPillD: {
      backgroundColor: `${theme.colors.status.error}1A`,
      borderColor: `${theme.colors.status.error}4D`,
    },
    mrPillT: {
      fontSize: 10,
      lineHeight: 14,
      letterSpacing: RTL ? 0 : 0.2,
      includeFontPadding: false,
    },

    screen: {
      flex: 1,
      backgroundColor: theme.colors.canvas.background,
    },
    scroll: {},
    sec: {
      marginTop: 24,
    },
    card: {
      marginHorizontal: legacyTheme.layout.pagePaddingH,
      backgroundColor: theme.colors.canvas.surface,
      borderRadius: 14,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      ...theme.shadows[1],
    },

    foot: {
      alignItems: "center",
      marginTop: 24,
      paddingBottom: 16,
      gap: 6,
    },
    fPill: {
      alignItems: "center",
      gap: 6,
      backgroundColor: theme.colors.brand.primaryLight,
      borderRadius: 9999,
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
    },
    fBrand: {
      fontFamily: legacyTheme.fonts.bold,
      fontSize: 12,
      lineHeight: 17,
      color: theme.colors.brand.primary,
      includeFontPadding: false,
    },
    fVer: {
      fontFamily: legacyTheme.fonts.regular,
      fontSize: 10,
      lineHeight: 14,
      color: theme.colors.text.muted,
      includeFontPadding: false,
      marginTop: 4,
    },
  });
}
