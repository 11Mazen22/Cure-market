/**
 * AssistantChatScreen — native AI assistant conversation surface.
 *
 * Everything flows through the server-side `ai-gateway` in Auto mode: this
 * screen never picks a model, never talks to the AI provider directly and
 * never sees the provider key. Answers about prices, stock and order status
 * come from the gateway's server-side retrieval over caller-scoped store
 * data — the screen only renders them.
 *
 * Honest failure modes: provider/network problems surface as a localized
 * inline error with retry; the failed turn is removed and its text restored
 * to the input so nothing is silently lost.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Text as UIText, useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { theme as legacyTheme } from "@pharmacy/design-tokens";
import {
  sendAssistantMessage,
  describeAssistantError,
  type AssistantChatMessage,
  type AssistantLocale,
} from "@/features/assistant/api";
import { useMerchantConfig } from "@/config/merchantConfig";
import { flexRow, isRtl, textAlignStart, BACK_CHEVRON, FORWARD_ARROW } from "@/utils/layout";

const RTL = isRtl();
const TA = textAlignStart(RTL);

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
}

let entrySeq = 0;
function nextId(prefix: string): string {
  entrySeq += 1;
  return `${prefix}-${Date.now()}-${entrySeq}`;
}

function toApiMessages(entries: ChatEntry[]): AssistantChatMessage[] {
  return entries.map((entry) => ({ role: entry.role, content: entry.content }));
}

const SUGGESTION_KEYS = [
  { key: "assistant.suggestOrder", icon: "cube-outline" },
  { key: "assistant.suggestStock", icon: "medkit-outline" },
  { key: "assistant.suggestDelivery", icon: "bicycle-outline" },
  { key: "assistant.suggestRx", icon: "document-text-outline" },
] as const;

export function AssistantChatScreen() {
  const { theme } = useTheme();
  const styles = useMemo(() => getStyles(theme), [theme]);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const lang: AssistantLocale = i18n.language === "en" ? "en" : "ar";
  const enabled = useMerchantConfig().features.enableAiAssistant;

  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const scrollToEnd = useCallback((animated: boolean) => {
    // Deferred one frame so the new bubble is measured before scrolling.
    requestAnimationFrame(() => {
      scrollRef.current?.scrollToEnd({ animated });
    });
  }, []);

  const send = useCallback(
    async (raw: string) => {
      const content = raw.trim();
      if (!content || sending || !enabled) return;

      if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
      setError(null);
      setInput("");

      const userEntry: ChatEntry = { id: nextId("u"), role: "user", content };
      const history = [...messages, userEntry];
      setMessages(history);
      setSending(true);
      scrollToEnd(true);

      try {
        const reply = await sendAssistantMessage({
          messages: toApiMessages(history),
          locale: lang,
          surface: "native",
        });
        if (!mountedRef.current) return;
        setMessages([...history, { id: nextId("a"), role: "assistant", content: reply.reply }]);
        scrollToEnd(true);
        if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } catch (thrown) {
        if (!mountedRef.current) return;
        // Remove the failed turn and restore its text so the customer can
        // retry without losing what they typed.
        setMessages(messages);
        setInput(content);
        setError(describeAssistantError(thrown, lang));
        if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } finally {
        if (mountedRef.current) setSending(false);
      }
    },
    [enabled, lang, messages, scrollToEnd, sending],
  );

  const retry = useCallback(() => {
    if (input.trim().length === 0) return;
    void send(input);
  }, [input, send]);

  const goBack = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    if (router.canGoBack()) router.back();
    else router.replace("/(customer)/(tabs)" as never);
  }, [router]);

  const canSend = input.trim().length > 0 && !sending && enabled;

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: insets.top }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <View style={[styles.header, { flexDirection: flexRow(RTL) }]}>
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel={t("common.back", "Back")}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}
        >
          <Ionicons name={BACK_CHEVRON} size={20} color={theme.colors.text.primary} />
        </Pressable>

        <View style={styles.headerText}>
          <UIText weight="black" style={styles.headerTitle} numberOfLines={1}>
            {t("assistant.title")}
          </UIText>
          <View style={[styles.headerMeta, { flexDirection: flexRow(RTL) }]}>
            <View style={styles.autoPill}>
              <Ionicons name="sparkles" size={11} color={theme.colors.brand.primary} />
              <UIText weight="bold" style={styles.autoPillText}>
                {t("assistant.autoBadge")}
              </UIText>
            </View>
            <UIText weight="semibold" style={styles.headerSub} numberOfLines={1}>
              {t("assistant.subtitle")}
            </UIText>
          </View>
        </View>
      </View>

      {!enabled ? (
        <View style={styles.disabledWrap}>
          <View style={styles.disabledIcon}>
            <Ionicons name="sparkles-outline" size={30} color={theme.colors.brand.primary} />
          </View>
          <UIText weight="black" style={styles.disabledTitle}>
            {t("assistant.disabledTitle")}
          </UIText>
          <UIText weight="semibold" style={styles.disabledBody}>
            {t("assistant.disabledBody")}
          </UIText>
        </View>
      ) : (
        <>
          {/* ── Messages ───────────────────────────────────────────────── */}
          <ScrollView
            ref={scrollRef}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => scrollToEnd(true)}
          >
            {messages.length === 0 && (
              <View style={styles.emptyWrap}>
                <View style={styles.emptyIcon}>
                  <Ionicons name="chatbubbles-outline" size={26} color={theme.colors.brand.primary} />
                </View>
                <UIText weight="black" style={styles.emptyTitle}>
                  {t("assistant.emptyTitle")}
                </UIText>
                <UIText weight="semibold" style={styles.emptyBody}>
                  {t("assistant.emptyBody")}
                </UIText>
                <View style={styles.chipsWrap}>
                  {SUGGESTION_KEYS.map((suggestion) => (
                    <Pressable
                      key={suggestion.key}
                      onPress={() => void send(t(suggestion.key))}
                      accessibilityRole="button"
                      accessibilityLabel={t(suggestion.key)}
                      style={({ pressed }) => [styles.chip, pressed && { opacity: 0.75 }]}
                    >
                      <Ionicons name={suggestion.icon} size={14} color={theme.colors.brand.primary} />
                      <UIText weight="bold" style={styles.chipText}>
                        {t(suggestion.key)}
                      </UIText>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {messages.map((entry) => {
              const isUser = entry.role === "user";
              return (
                <View
                  key={entry.id}
                  style={[
                    styles.bubbleRow,
                    { justifyContent: isUser ? (RTL ? "flex-start" : "flex-end") : RTL ? "flex-end" : "flex-start" },
                  ]}
                >
                  <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleAssistant]}>
                    <UIText
                      weight={isUser ? "semibold" : "regular"}
                      style={[styles.bubbleText, isUser && { color: theme.colors.text.inverse }]}
                    >
                      {entry.content}
                    </UIText>
                  </View>
                </View>
              );
            })}

            {sending && (
              <View style={[styles.bubbleRow, { justifyContent: RTL ? "flex-end" : "flex-start" }]}>
                <View style={[styles.bubble, styles.bubbleAssistant, styles.typingBubble]}>
                  <ActivityIndicator size="small" color={theme.colors.brand.primary} />
                  <UIText weight="semibold" style={styles.typingText}>
                    {t("assistant.thinking")}
                  </UIText>
                </View>
              </View>
            )}

            {/* ── Error with retry ─────────────────────────────────────── */}
            {error && (
              <View style={styles.errorCard}>
                <View style={[styles.errorRow, { flexDirection: flexRow(RTL) }]}>
                  <Ionicons name="alert-circle" size={16} color={theme.colors.status.error} />
                  <UIText weight="semibold" style={styles.errorText}>
                    {error}
                  </UIText>
                </View>
                <Pressable
                  onPress={retry}
                  disabled={sending || input.trim().length === 0}
                  accessibilityRole="button"
                  accessibilityLabel={t("assistant.retry")}
                  style={({ pressed }) => [
                    styles.retryBtn,
                    (sending || input.trim().length === 0) && { opacity: 0.5 },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Ionicons name="refresh" size={14} color={theme.colors.brand.primary} />
                  <UIText weight="black" style={styles.retryText}>
                    {t("assistant.retry")}
                  </UIText>
                </Pressable>
              </View>
            )}

            <UIText weight="medium" style={styles.disclaimer}>
              {t("assistant.disclaimer")}
            </UIText>
          </ScrollView>

          {/* ── Composer ───────────────────────────────────────────────── */}
          <View
            style={[
              styles.composer,
              {
                paddingBottom: Math.max(insets.bottom, 10),
                backgroundColor: theme.colors.canvas.surface,
                borderTopColor: theme.colors.border.subtle,
              },
            ]}
          >
            <View style={[styles.inputRow, { flexDirection: flexRow(RTL) }]}>
              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder={t("assistant.inputPlaceholder")}
                placeholderTextColor={theme.colors.text.muted}
                style={[styles.input, { backgroundColor: theme.colors.canvas.surfaceMuted, color: theme.colors.text.primary }]}
                multiline
                maxLength={1000}
                editable={!sending}
                accessibilityLabel={t("assistant.inputPlaceholder")}
              />
              <Pressable
                onPress={() => void send(input)}
                disabled={!canSend}
                accessibilityRole="button"
                accessibilityLabel={t("assistant.send")}
                style={({ pressed }) => [
                  styles.sendBtn,
                  { backgroundColor: canSend ? theme.colors.brand.primary : theme.colors.canvas.surfaceMuted },
                  pressed && canSend && { opacity: 0.85 },
                ]}
              >
                <Ionicons
                  name={FORWARD_ARROW}
                  size={20}
                  color={canSend ? theme.colors.text.inverse : theme.colors.text.muted}
                />
              </Pressable>
            </View>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
}

function getStyles(theme: NativeTheme) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.colors.canvas.background,
    },
    header: {
      alignItems: "center",
      gap: 12,
      paddingHorizontal: legacyTheme.layout.pagePaddingH,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border.subtle,
      backgroundColor: theme.colors.canvas.surface,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.colors.canvas.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border.subtle,
      flexShrink: 0,
    },
    headerText: {
      flex: 1,
      minWidth: 0,
      gap: 3,
    },
    headerTitle: {
      fontSize: 16,
      lineHeight: 22,
      color: theme.colors.text.primary,
      textAlign: TA,
      includeFontPadding: false,
    },
    headerMeta: {
      alignItems: "center",
      gap: 8,
    },
    autoPill: {
      flexDirection: flexRow(RTL),
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 9999,
      backgroundColor: theme.colors.brand.primaryLight,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
    },
    autoPillText: {
      fontSize: 10,
      lineHeight: 13,
      color: theme.colors.brand.primary,
      includeFontPadding: false,
    },
    headerSub: {
      flexShrink: 1,
      fontSize: 11,
      lineHeight: 15,
      color: theme.colors.text.muted,
      textAlign: TA,
      includeFontPadding: false,
    },

    list: {
      flex: 1,
    },
    listContent: {
      padding: legacyTheme.layout.pagePaddingH,
      paddingBottom: 16,
      gap: 10,
    },

    emptyWrap: {
      alignItems: "center",
      paddingTop: 28,
      gap: 10,
    },
    emptyIcon: {
      width: 64,
      height: 64,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.colors.brand.primaryLight,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
    },
    emptyTitle: {
      fontSize: 17,
      lineHeight: 23,
      color: theme.colors.text.primary,
      textAlign: "center",
      includeFontPadding: false,
    },
    emptyBody: {
      fontSize: 13,
      lineHeight: 19,
      color: theme.colors.text.muted,
      textAlign: "center",
      paddingHorizontal: 12,
      includeFontPadding: false,
    },
    chipsWrap: {
      marginTop: 10,
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      gap: 8,
    },
    chip: {
      flexDirection: flexRow(RTL),
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 9999,
      backgroundColor: theme.colors.canvas.surface,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
    },
    chipText: {
      fontSize: 12,
      lineHeight: 16,
      color: theme.colors.text.primary,
      includeFontPadding: false,
    },

    bubbleRow: {
      flexDirection: "row",
    },
    bubble: {
      maxWidth: "84%",
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    bubbleUser: {
      backgroundColor: theme.colors.brand.primary,
      borderTopStartRadius: 4,
    },
    bubbleAssistant: {
      backgroundColor: theme.colors.canvas.surface,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      borderTopEndRadius: 4,
    },
    bubbleText: {
      fontSize: 14,
      lineHeight: 21,
      color: theme.colors.text.primary,
      textAlign: TA,
      includeFontPadding: false,
    },
    typingBubble: {
      flexDirection: flexRow(RTL),
      alignItems: "center",
      gap: 8,
    },
    typingText: {
      fontSize: 12,
      lineHeight: 16,
      color: theme.colors.text.muted,
      includeFontPadding: false,
    },

    errorCard: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: `${theme.colors.status.error}4D`,
      backgroundColor: `${theme.colors.status.error}14`,
      padding: 12,
      gap: 10,
    },
    errorRow: {
      alignItems: "flex-start",
      gap: 8,
    },
    errorText: {
      flex: 1,
      fontSize: 13,
      lineHeight: 19,
      color: theme.colors.status.error,
      textAlign: TA,
      includeFontPadding: false,
    },
    retryBtn: {
      alignSelf: "flex-start",
      flexDirection: flexRow(RTL),
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 9999,
      backgroundColor: theme.colors.canvas.surface,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
    },
    retryText: {
      fontSize: 12,
      lineHeight: 16,
      color: theme.colors.brand.primary,
      includeFontPadding: false,
    },

    disclaimer: {
      marginTop: 6,
      fontSize: 10.5,
      lineHeight: 15,
      color: theme.colors.text.muted,
      textAlign: "center",
      paddingHorizontal: 10,
      includeFontPadding: false,
    },

    composer: {
      paddingHorizontal: legacyTheme.layout.pagePaddingH,
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    inputRow: {
      alignItems: "flex-end",
      gap: 10,
    },
    input: {
      flex: 1,
      minHeight: 44,
      maxHeight: 120,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingTop: 12,
      paddingBottom: 12,
      fontSize: 14,
      lineHeight: 20,
      textAlign: TA,
    },
    sendBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },

    disabledWrap: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 32,
      gap: 10,
    },
    disabledIcon: {
      width: 64,
      height: 64,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.colors.brand.primaryLight,
      borderWidth: 1,
      borderColor: theme.colors.border.default,
      marginBottom: 6,
    },
    disabledTitle: {
      fontSize: 17,
      lineHeight: 23,
      color: theme.colors.text.primary,
      textAlign: "center",
      includeFontPadding: false,
    },
    disabledBody: {
      fontSize: 13,
      lineHeight: 19,
      color: theme.colors.text.muted,
      textAlign: "center",
      includeFontPadding: false,
    },
  });
}
