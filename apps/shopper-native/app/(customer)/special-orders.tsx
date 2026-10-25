import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Text as UIText, useTheme } from "@pharmacy/ui-native";

import { useAuth } from "@/features/auth";
import { useAppLanguage } from "@/i18n/LanguageProvider";
import {
  listMySpecialOrderRequests,
  submitSpecialOrderRequest,
  validateSpecialOrderInput,
  type SpecialOrderRequestRecord,
} from "@/features/special-orders/api";
import { flexRow, isRtl, textAlignStart } from "@/utils/layout";

const RTL = isRtl();
const TA = textAlignStart(RTL);

export default function SpecialOrdersScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { language } = useAppLanguage();
  const isAr = language === "ar";
  const { user } = useAuth();

  const [customerName, setCustomerName] = useState(user?.name ?? "");
  const [customerPhone, setCustomerPhone] = useState("");
  const [medicationName, setMedicationName] = useState("");
  const [strength, setStrength] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [requests, setRequests] = useState<SpecialOrderRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);

  useEffect(() => {
    if (user?.name && !customerName) setCustomerName(user.name);
  }, [user?.name, customerName]);

  const loadMyRequests = useCallback(async () => {
    if (!user?.id) return;
    setLoadingRequests(true);
    try {
      const rows = await listMySpecialOrderRequests(user.id);
      setRequests(rows);
    } catch {
      // Non-blocking if offline
    } finally {
      setLoadingRequests(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadMyRequests();
  }, [loadMyRequests]);

  const handleSubmit = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const parsedQty = Number(quantity) || 1;
    const check = validateSpecialOrderInput({
      customerName,
      customerPhone,
      medicationName,
      strength,
      quantity: parsedQty,
      notes,
    });
    if (!check.valid) {
      setErrorMsg(isAr ? (check.errorAr ?? "بيانات غير مكتملة") : (check.errorEn ?? "Invalid input"));
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitSpecialOrderRequest(user?.id ?? null, {
        customerName,
        customerPhone,
        medicationName,
        strength,
        quantity: parsedQty,
        notes,
      });
      setRequests((prev) => [created, ...prev]);
      setMedicationName("");
      setStrength("");
      setQuantity("1");
      setNotes("");
      setSuccessMsg(
        isAr
          ? "تم تسجيل طلب توفير الدواء في دفتر النواقص وسنتواصل معك فور توفره."
          : "Your medication availability request has been logged in our shortage notebook.",
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const statusLabel = (status: SpecialOrderRequestRecord["status"]) => {
    if (status === "fulfilled") return isAr ? "تم التوفير" : "Fulfilled";
    if (status === "reviewing") return isAr ? "قيد المراجعة والتوريد" : "Sourcing";
    if (status === "cancelled") return isAr ? "ملغى" : "Cancelled";
    return isAr ? "قيد المتابعة" : "Submitted";
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <View
        style={[
          styles.header,
          {
            backgroundColor: theme.colors.canvas.surface,
            borderBottomColor: theme.colors.border.default,
            flexDirection: flexRow(RTL),
          },
        ]}
      >
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons
            name={RTL ? "arrow-forward" : "arrow-back"}
            size={22}
            color={theme.colors.text.primary}
          />
        </Pressable>
        <View style={{ flex: 1 }}>
          <UIText style={[styles.headerTitle, { color: theme.colors.text.primary, textAlign: TA }]}>
            {isAr ? "طلب توفير دواء (دفتر النواقص)" : "Medicine Availability Request"}
          </UIText>
          <UIText style={[styles.headerSub, { color: theme.colors.text.secondary, textAlign: TA }]}>
            {isAr
              ? "اطلب أي دواء غير متوفر وسنقوم بتوفيره وإبلاغك فوراً"
              : "Request hard-to-find medications and we will notify you as soon as stock arrives"}
          </UIText>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.canvas.surface,
              borderColor: theme.colors.border.default,
            },
          ]}
        >
          <UIText style={[styles.sectionTitle, { color: theme.colors.text.primary, textAlign: TA }]}>
            {isAr ? "بيانات الدواء المطلوب" : "Requested Medication Details"}
          </UIText>

          {errorMsg && (
            <View style={[styles.banner, { backgroundColor: "#FEF2F2", borderColor: "#FECACA" }]}>
              <UIText style={{ color: "#B91C1C", fontSize: 13, textAlign: TA }}>{errorMsg}</UIText>
            </View>
          )}
          {successMsg && (
            <View style={[styles.banner, { backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" }]}>
              <UIText style={{ color: "#047857", fontSize: 13, textAlign: TA }}>{successMsg}</UIText>
            </View>
          )}

          <UIText style={[styles.label, { color: theme.colors.text.secondary, textAlign: TA }]}>
            {isAr ? "اسم المريض / مقدم الطلب *" : "Requester Name *"}
          </UIText>
          <TextInput
            value={customerName}
            onChangeText={setCustomerName}
            placeholder={isAr ? "الاسم الكامل" : "Full name"}
            placeholderTextColor={theme.colors.text.muted}
            style={[
              styles.input,
              {
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.default,
                textAlign: TA,
              },
            ]}
          />

          <UIText style={[styles.label, { color: theme.colors.text.secondary, textAlign: TA }]}>
            {isAr ? "رقم الهاتف / واتساب للتواصل *" : "Phone / WhatsApp Number *"}
          </UIText>
          <TextInput
            value={customerPhone}
            onChangeText={setCustomerPhone}
            keyboardType="phone-pad"
            placeholder="010xxxxxxxx"
            placeholderTextColor={theme.colors.text.muted}
            style={[
              styles.input,
              {
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.default,
                textAlign: "left",
              },
            ]}
          />

          <UIText style={[styles.label, { color: theme.colors.text.secondary, textAlign: TA }]}>
            {isAr ? "اسم الدواء المطلوب *" : "Medication Name *"}
          </UIText>
          <TextInput
            value={medicationName}
            onChangeText={setMedicationName}
            placeholder={isAr ? "مثال: الإنسولين، أوجمنتين 1 جم..." : "e.g., Augmentin 1g, Lantus..."}
            placeholderTextColor={theme.colors.text.muted}
            style={[
              styles.input,
              {
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.default,
                textAlign: TA,
              },
            ]}
          />

          <View style={[styles.row, { flexDirection: flexRow(RTL) }]}>
            <View style={{ flex: 1 }}>
              <UIText style={[styles.label, { color: theme.colors.text.secondary, textAlign: TA }]}>
                {isAr ? "التركيز / الشكل الدوائي" : "Strength / Form"}
              </UIText>
              <TextInput
                value={strength}
                onChangeText={setStrength}
                placeholder={isAr ? "500 مجم / أقراص" : "500mg tablets"}
                placeholderTextColor={theme.colors.text.muted}
                style={[
                  styles.input,
                  {
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.default,
                    textAlign: TA,
                  },
                ]}
              />
            </View>
            <View style={{ width: 100 }}>
              <UIText style={[styles.label, { color: theme.colors.text.secondary, textAlign: TA }]}>
                {isAr ? "الكمية" : "Quantity"}
              </UIText>
              <TextInput
                value={quantity}
                onChangeText={setQuantity}
                keyboardType="number-pad"
                placeholder="1"
                placeholderTextColor={theme.colors.text.muted}
                style={[
                  styles.input,
                  {
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.default,
                    textAlign: "center",
                  },
                ]}
              />
            </View>
          </View>

          <UIText style={[styles.label, { color: theme.colors.text.secondary, textAlign: TA }]}>
            {isAr ? "ملاحظات إضافية للصيدلي" : "Additional Notes for Pharmacist"}
          </UIText>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
            placeholder={
              isAr ? "هل تقبل البديل المحلي بنفس المادة الفعالة؟" : "Are you open to generic equivalents?"
            }
            placeholderTextColor={theme.colors.text.muted}
            style={[
              styles.input,
              styles.textArea,
              {
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.default,
                textAlign: TA,
              },
            ]}
          />

          <Pressable
            onPress={() => void handleSubmit()}
            disabled={submitting}
            style={[
              styles.submitBtn,
              {
                backgroundColor: theme.colors.brand.primary,
                opacity: submitting ? 0.6 : 1,
                flexDirection: flexRow(RTL),
              },
            ]}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <>
                <Ionicons name="medkit-outline" size={18} color="#FFFFFF" />
                <UIText style={styles.submitBtnText}>
                  {isAr ? "تسجيل طلب توفير الدواء" : "Submit Medicine Request"}
                </UIText>
              </>
            )}
          </Pressable>
        </View>

        {user?.id && (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.canvas.surface,
                borderColor: theme.colors.border.default,
              },
            ]}
          >
            <View style={[styles.sectionHeaderRow, { flexDirection: flexRow(RTL) }]}>
              <UIText style={[styles.sectionTitle, { color: theme.colors.text.primary, textAlign: TA }]}>
                {isAr ? "طلباتي السابقة لتوفير الأدوية" : "My Previous Requests"}
              </UIText>
              <Pressable onPress={() => void loadMyRequests()}>
                <Ionicons name="refresh-outline" size={18} color={theme.colors.brand.primary} />
              </Pressable>
            </View>

            {loadingRequests ? (
              <ActivityIndicator color={theme.colors.brand.primary} style={{ marginVertical: 16 }} />
            ) : requests.length === 0 ? (
              <UIText style={{ color: theme.colors.text.secondary, fontSize: 13, textAlign: TA }}>
                {isAr ? "لا توجد طلبات مسجلة بعد." : "No medication requests submitted yet."}
              </UIText>
            ) : (
              requests.map((req) => (
                <View
                  key={req.id}
                  style={[
                    styles.reqItem,
                    { borderColor: theme.colors.border.default, flexDirection: flexRow(RTL) },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <UIText style={{ fontWeight: "700", color: theme.colors.text.primary, textAlign: TA }}>
                      {req.medication_name} {req.strength ? `(${req.strength})` : ""} × {req.quantity}
                    </UIText>
                    <UIText style={{ fontSize: 11, color: theme.colors.text.secondary, textAlign: TA }}>
                      {new Date(req.created_at).toLocaleDateString(isAr ? "ar-EG" : "en-GB")}
                    </UIText>
                  </View>
                  <View
                    style={[
                      styles.badge,
                      {
                        backgroundColor:
                          req.status === "fulfilled"
                            ? "#D1FAE5"
                            : req.status === "reviewing"
                              ? "#E0F2FE"
                              : "#FEF3C7",
                      },
                    ]}
                  >
                    <UIText
                      style={{
                        fontSize: 11,
                        fontWeight: "700",
                        color:
                          req.status === "fulfilled"
                            ? "#047857"
                            : req.status === "reviewing"
                              ? "#0369A1"
                              : "#B45309",
                      }}
                    >
                      {statusLabel(req.status)}
                    </UIText>
                  </View>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    alignItems: "center",
    gap: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "800",
  },
  headerSub: {
    fontSize: 12,
    marginTop: 2,
  },
  scrollContent: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  sectionHeaderRow: {
    justifyContent: "space-between",
    alignItems: "center",
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "800",
  },
  banner: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
  },
  label: {
    fontSize: 12,
    fontWeight: "700",
    marginTop: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  textArea: {
    minHeight: 74,
    textAlignVertical: "top",
  },
  row: {
    gap: 10,
  },
  submitBtn: {
    marginTop: 8,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  submitBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
  reqItem: {
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 6,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
});
