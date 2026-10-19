import React, { useEffect, useMemo, useState } from "react";
import { abortTimeout } from "@/utils/timeout";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  useReducedMotion
} from "react-native-reanimated";
import * as Haptics from "expo-haptics";

import { signIn, getAuthError } from "@/features/auth";
import { supabase } from "@/lib/supabase";
import { getRoleHomeRoute } from "@/features/auth/roleNavigation";
import { normalizeRole } from "@/features/auth/role";
import { signInWithProvider } from "@/features/auth/socialAuth";
import { LangSwitcher } from "@/features/auth/components/LangSwitcher";
import { SocialButtons } from "@/features/auth/components/SocialButtons";
import { AuthDivider } from "@/features/auth/components/AuthDivider";
import { AuthField } from "@/features/auth/components/AuthField";
import { AppLogo } from "@/shared/components/AppLogo";
import { Button, Text as UIText } from "@pharmacy/ui-native";
import { useTheme } from "@pharmacy/ui-native";
import type { NativeTheme } from "@pharmacy/ui-native";

import { theme as legacyTheme } from "@pharmacy/design-tokens";
import { flexRow, isRtl } from "@/utils/layout";
import { getMerchantBrandName } from "@/config/merchantConfig";

const IS_RTL = isRtl();

export default function LoginScreen() {
  const { theme } = useTheme();
  const styles = useMemo(() => getStyles(theme), [theme]);
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { redirect } = useLocalSearchParams<{ redirect?: string }>();
  const destination = redirect ? decodeURIComponent(redirect) : "/(customer)/(tabs)";
  const brandName = getMerchantBrandName(i18n.language === "en" ? "en" : "ar");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [pendingConfirmation, setPendingConfirmation] = useState(false);

  const haloPulse = useSharedValue(1);

  useEffect(() => {
    if (!reducedMotion) {
      haloPulse.value = withRepeat(withTiming(1.15, { duration: 3000 }), -1, true);
    }
  }, [reducedMotion, haloPulse]);

  const animatedHalo = useAnimatedStyle(() => ({
    transform: [{ scale: haloPulse.value }],
    opacity: 0.6 - (haloPulse.value - 1) * 2,
  }));

  const handleLogin = async () => {
    if (!email || !password) {
      setError(t("auth.errorEmptyFields", { defaultValue: "Please enter your credentials." }));
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setError("");
    setLoading(true);
    try {
      const signedInUser = await signIn(email, password);
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (!redirect) {
        try {
          const { data } = await supabase
            .from("profiles")
            .select("role")
            .eq("id", signedInUser.id)
            .abortSignal(abortTimeout(4_000))
            .maybeSingle();
          const role = normalizeRole((data as { role?: string } | null)?.role);
          router.replace(getRoleHomeRoute(role) as never);
          return;
        } catch {
          // Fall through to the default destination below.
        }
      }
      router.replace(destination as never);
    } catch (err: unknown) {
      const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
      if (msg.includes("email not confirmed") || msg.includes("email_not_confirmed")) {
        setPendingConfirmation(true);
        if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } else {
        setError(getAuthError(err));
        if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={[styles.root, { backgroundColor: theme.colors.canvas.background }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 8) + 4, flexDirection: flexRow(IS_RTL) }]}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.closeBtn, { backgroundColor: theme.colors.canvas.surface, borderColor: theme.colors.border.default }]}
          accessibilityRole="button"
          accessibilityLabel={t("common.close", "Close")}
        >
          <Ionicons name="close" size={22} color={theme.colors.text.primary} />
        </Pressable>
        <LangSwitcher />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {pendingConfirmation ? (
            <Animated.View entering={FadeInDown.duration(500).springify()} style={[styles.formCard, { backgroundColor: theme.colors.canvas.surface, borderColor: theme.colors.border.default, alignItems: "center", paddingVertical: 40 }]}>
              <View style={[styles.confirmIcon, { backgroundColor: `${theme.colors.status.warning}1A` }]}>
                <Ionicons name="mail-unread-outline" size={40} color={theme.colors.status.warning} />
              </View>
              <UIText style={[styles.welcomeTitle, { color: theme.colors.text.primary, fontSize: 22, marginTop: 20, textAlign: "center" }]}>
                {t("auth.checkEmail", { defaultValue: "Verify Your Email" })}
              </UIText>
              <UIText style={[styles.welcomeSub, { color: theme.colors.text.secondary, textAlign: "center", marginTop: 12 }]}>
                {t("auth.emailNotConfirmed", { defaultValue: "Your email address has not been verified yet. Please check your inbox for the confirmation link sent to:" })}
              </UIText>
              <UIText style={{ fontFamily: legacyTheme.fonts.bold, color: theme.colors.brand.primary, marginTop: 6, textAlign: "center" }}>
                {email}
              </UIText>

              <Button
                label={t("auth.resendEmail", { defaultValue: "Resend Verification Email" })}
                onPress={async () => {
                  try {
                    setLoading(true);
                    await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: 'shopper://auth-callback' }});
                    if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    setError(t("auth.emailResent", { defaultValue: "Verification email sent!" }));
                  } catch (e) {
                    setError(getAuthError(e));
                  } finally {
                    setLoading(false);
                  }
                }}
                loading={loading}
                style={[styles.loginBtn, { marginTop: 28, width: "100%" }]}
              />
              <Pressable onPress={() => setPendingConfirmation(false)} style={{ marginTop: 20, padding: 8 }}>
                <UIText style={{ fontFamily: legacyTheme.fonts.bold, color: theme.colors.text.secondary, fontSize: 16 }}>
                  {t("auth.useDifferentEmail", { defaultValue: "Use a different email" })}
                </UIText>
              </Pressable>

              {!!error && (
                <View style={{ marginTop: 16 }}>
                  <Animated.View entering={FadeIn.duration(200)} style={[styles.errorBox, { backgroundColor: `${theme.colors.status.error}1A`, borderColor: theme.colors.status.error }]}>
                    <Ionicons name="alert-circle" size={20} color={theme.colors.status.error} />
                    <UIText style={[styles.errorText, { color: theme.colors.status.error }]}>{error}</UIText>
                  </Animated.View>
                </View>
              )}
            </Animated.View>
          ) : (
            <>
              <Animated.View entering={FadeInDown.duration(600).springify()} style={styles.heroSection}>
                <View style={styles.logoWrapper}>
                  <Animated.View style={[styles.halo, { backgroundColor: theme.colors.brand.primaryLight }, animatedHalo]} />
                  <AppLogo size={80} />
                </View>
                <UIText style={[styles.welcomeTitle, { color: theme.colors.text.primary }]}>{t("auth.welcomeBack", { defaultValue: "Welcome Back" })}</UIText>
                <UIText style={[styles.welcomeSub, { color: theme.colors.text.secondary }]}>{t("auth.loginSubtitle", { defaultValue: "Sign in securely to your account." })}</UIText>
              </Animated.View>

              <Animated.View entering={FadeInDown.duration(600).delay(100).springify()} style={[styles.formCard, { backgroundColor: theme.colors.canvas.surface, borderColor: theme.colors.border.default }]}>
                {!!error && (
                  <Animated.View entering={FadeIn.duration(200)} style={[styles.errorBox, { backgroundColor: `${theme.colors.status.error}1A`, borderColor: theme.colors.status.error }]}>
                    <Ionicons name="alert-circle" size={20} color={theme.colors.status.error} />
                    <UIText style={[styles.errorText, { color: theme.colors.status.error }]}>{error}</UIText>
                  </Animated.View>
                )}

                <AuthField
                  label={t("auth.emailLabel", { defaultValue: "Email or Phone" })}
                  icon="person-outline"
                  value={email}
                  onChangeText={(v: string) => { setEmail(v); setError(""); }}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  returnKeyType="next"
                />
                <View style={{ height: 16 }} />
                <AuthField
                  label={t("auth.passwordLabel", { defaultValue: "Password" })}
                  icon="lock-closed-outline"
                  value={password}
                  onChangeText={(v: string) => { setPassword(v); setError(""); }}
                  secure
                  autoComplete="password"
                  returnKeyType="done"
                  onSubmitEditing={handleLogin}
                />

                <View style={[styles.optionsRow, { flexDirection: flexRow(IS_RTL) }]}>
                  <Link href="/(auth)/forgot-password" asChild>
                    <Pressable>
                      <UIText style={styles.forgotText}>{t("auth.forgotPassword", { defaultValue: "Forgot Password?" })}</UIText>
                    </Pressable>
                  </Link>
                </View>

                <Button
                  label={t("auth.loginBtn", { defaultValue: "Sign In" })}
                  onPress={handleLogin}
                  loading={loading}
                  style={styles.loginBtn}
                />
              </Animated.View>

              <Animated.View entering={FadeInDown.duration(600).delay(200).springify()}>
                <AuthDivider />
                <SocialButtons
                  onSocialPress={(provider) => signInWithProvider(provider).catch(() => {})}
                  loading={loading}
                />
              </Animated.View>

              <Animated.View entering={FadeIn.duration(800).delay(300)} style={styles.footerRow}>
                <UIText style={[styles.footerText, { color: theme.colors.text.secondary }]}>
                  {t("auth.noAccount", { brand: brandName, defaultValue: `New to ${brandName}?` })}
                </UIText>
                <Link href="/(auth)/register" asChild>
                  <Pressable>
                    <UIText style={styles.footerLink}>{t("auth.createAccount", { defaultValue: "Create Account" })}</UIText>
                  </Pressable>
                </Link>
              </Animated.View>
            </>
          )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function getStyles(theme: NativeTheme) {
  return StyleSheet.create({
    root: { flex: 1 },
    topBar: { paddingHorizontal: 16, paddingBottom: 8, justifyContent: "space-between", alignItems: "center", zIndex: 10 },
    closeBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
    scrollContent: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 60 },
    heroSection: { alignItems: "center", marginBottom: 28 },
    logoWrapper: { width: 108, height: 108, alignItems: "center", justifyContent: "center", marginBottom: 20 },
    halo: { position: "absolute", width: 124, height: 124, borderRadius: 62 },
    welcomeTitle: { fontFamily: legacyTheme.fonts.extrabold, fontSize: 28, lineHeight: 36, marginBottom: 8, textAlign: "center" },
    welcomeSub: { fontFamily: legacyTheme.fonts.regular, fontSize: 15, textAlign: "center", paddingHorizontal: 20, lineHeight: 22 },
    formCard: { borderRadius: 22, borderWidth: 1, padding: 24, marginBottom: 24, ...theme.shadows[1] },
    optionsRow: { justifyContent: "flex-end", marginTop: 12, marginBottom: 24 },
    forgotText: { fontFamily: legacyTheme.fonts.bold, fontSize: 13, color: theme.colors.brand.primary },
    loginBtn: { height: 54, borderRadius: 14 },
    errorBox: { flexDirection: flexRow(IS_RTL), alignItems: "center", padding: 12, borderRadius: 12, borderWidth: 1, gap: 8, marginBottom: 16 },
    errorText: { flex: 1, fontFamily: legacyTheme.fonts.bold, fontSize: 13 },
    confirmIcon: { width: 80, height: 80, borderRadius: 40, alignItems: "center", justifyContent: "center" },
    footerRow: { flexDirection: flexRow(IS_RTL), alignItems: "center", justifyContent: "center", marginTop: 28, gap: 6 },
    footerText: { fontFamily: legacyTheme.fonts.medium, fontSize: 14 },
    footerLink: { fontFamily: legacyTheme.fonts.bold, fontSize: 14, color: theme.colors.brand.primary },
  });
}
