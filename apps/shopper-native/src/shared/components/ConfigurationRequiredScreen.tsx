/**
 * ConfigurationRequiredScreen — root-level fail-closed diagnostic UI.
 *
 * Rendered when Supabase environment configuration is missing or invalid.
 * Follows the zero-dependency rule from ErrorBoundary:
 *   1. System font only (Cairo may not be registered).
 *   2. Self-contained styles with hardcoded colors (no runtime dependency on external stores).
 *   3. No network calls or side effects.
 *   4. Clear bilingual guidance (English + Arabic) in a clean editorial diagnostic card.
 */

import React from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

interface Props {
  diagnostic: string;
}

export function ConfigurationRequiredScreen({ diagnostic }: Props): React.ReactElement {
  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom", "left", "right"]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          <View style={styles.statusPill}>
            <View style={styles.statusDot} />
            <Text style={styles.statusPillText}>FAIL-CLOSED SECURITY MODE</Text>
          </View>

          <Text style={styles.titleEn}>Store Configuration Required</Text>
          <Text style={styles.titleAr}>مطلوب ضبط إعدادات المتجر والاتصال</Text>

          <Text style={styles.description}>
            The shopper application cannot start because the backend connection
            parameters are missing or invalid. Automatic fallbacks are disabled
            to guarantee tenant isolation and security containment.
          </Text>

          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardLabel}>DIAGNOSTIC REPORT</Text>
              <Text style={styles.cardLabelAr}>تقرير التشخيص</Text>
            </View>
            <View style={styles.diagnosticBox}>
              <Text style={styles.diagnosticText} selectable>
                {diagnostic}
              </Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardLabel}>REQUIRED ENVIRONMENT</Text>
              <Text style={styles.cardLabelAr}>المتغيرات المطلوبة</Text>
            </View>
            <Text style={styles.subLabel}>
              Configure the public client keys in apps/shopper-native/.env:
            </Text>
            <View style={styles.codeBlock}>
              <Text style={styles.codeText} selectable>
                {"EXPO_PUBLIC_SUPABASE_URL=https://<project>.supabase.co\nEXPO_PUBLIC_SUPABASE_ANON_KEY=<public-anon-key>"}
              </Text>
            </View>
          </View>

          <View style={styles.noticeBox}>
            <View style={styles.noticeBadge}>
              <Text style={styles.noticeBadgeText}>INFO</Text>
            </View>
            <Text style={styles.noticeText}>
              All network requests, realtime subscriptions, and offline sync queues
              remain suspended until valid public environment variables are supplied.
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F6F8FB",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 32,
  },
  container: {
    width: "100%",
    maxWidth: 440,
    alignItems: "center",
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEE2E2",
    borderColor: "#FECACA",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 18,
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#DC2626",
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#991B1B",
    letterSpacing: 0.6,
  },
  titleEn: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0A1220",
    textAlign: "center",
    marginBottom: 4,
  },
  titleAr: {
    fontSize: 17,
    fontWeight: "700",
    color: "#0E7E74",
    textAlign: "center",
    marginBottom: 14,
  },
  description: {
    fontSize: 13,
    lineHeight: 20,
    color: "#4B5669",
    textAlign: "center",
    marginBottom: 22,
  },
  card: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#E4EAF1",
  },
  cardHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  cardLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0A1220",
    letterSpacing: 0.5,
  },
  cardLabelAr: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  subLabel: {
    fontSize: 12,
    color: "#4B5669",
    marginBottom: 10,
  },
  diagnosticBox: {
    backgroundColor: "#FEF2F2",
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  diagnosticText: {
    fontSize: 12,
    lineHeight: 18,
    color: "#B91C1C",
    fontFamily: "monospace",
  },
  codeBlock: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    padding: 12,
  },
  codeText: {
    fontSize: 11,
    lineHeight: 18,
    color: "#38BDF8",
    fontFamily: "monospace",
  },
  noticeBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    width: "100%",
    backgroundColor: "#E8F6F4",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "#BCE3DF",
    gap: 10,
    marginTop: 4,
  },
  noticeBadge: {
    backgroundColor: "#0E7E74",
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginTop: 1,
  },
  noticeBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    color: "#085B54",
  },
});
