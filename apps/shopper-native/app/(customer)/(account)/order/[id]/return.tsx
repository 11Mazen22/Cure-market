import React, { useState, useEffect, useRef } from "react";
import { View, ScrollView, StyleSheet, Pressable, ActivityIndicator, TextInput } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Text as UIText, useTheme, Button, Screen } from "@pharmacy/ui-native";
import { useOrderDetail } from "@/features/orders/hooks/useOrders";
import { HeaderBackButton } from "@/features/orders/components/OrderDetailHelpers";
import { isRtl, flexRow, textAlignStart } from "@/utils/layout";
import { supabase } from "@/lib/supabase";
import { useQueryClient } from "@tanstack/react-query";
import { showErrorSheet, showSuccessSheet } from "@/shared/store/appSheetStore";
import { returnEligibilityReasonKey } from "@/features/orders/lib/orderDetailJourney";

interface EligibleItem {
  order_item_id: number;
  product_id: string;
  purchased_quantity: number;
  already_returned: number;
  available_quantity: number;
  eligible: boolean;
  reason: string | null;
}

interface EligibilityResult {
  eligible: boolean;
  reason: string | null;
  items: EligibleItem[];
}

export default function OrderReturnScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { data: order, isLoading: isOrderLoading, refetch: refetchOrder } = useOrderDetail(id);

  const [eligibility, setEligibility] = useState<EligibilityResult | null>(null);
  const [isChecking, setIsChecking] = useState(true);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);
  
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submissionKey = useRef(`return-${id}-${Date.now()}`);
  const submittingRef = useRef(false);
  const [returnItems, setReturnItems] = useState<Record<number, number>>({});

  useEffect(() => {
    if (!id) return;
    setIsChecking(true);
    setEligibilityError(null);
    supabase.rpc("get_return_eligibility", { p_order_id: id as string })
      .then(({ error, data }) => {
        if (error) {
          setEligibilityError(error.message);
        } else {
          setEligibility(data as unknown as EligibilityResult);
        }
        setIsChecking(false);
      });
  }, [id]);

  if (isOrderLoading || isChecking) {
    return (
      <View style={[styles.centerScreen, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={theme.colors.brand.primary} />
      </View>
    );
  }

  if (!order) {
    return (
      <Screen edgeTop background={theme.colors.canvas.background} scroll={false}>
        <View style={[styles.header, { paddingTop: insets.top }]}>
          <HeaderBackButton onPress={() => router.back()} />
          <UIText variant="h2" weight="bold">{t("orders.requestReturn")}</UIText>
        </View>
        <View style={[styles.centerScreen, { paddingHorizontal: 24 }]}>
          <UIText variant="body" style={{ textAlign: "center" }}>{t("orders.loadErrorDesc")}</UIText>
          <Button label={String(t("common.retry"))} onPress={() => { void refetchOrder(); }} style={{ marginTop: 20 }} />
        </View>
      </Screen>
    );
  }

  const TEXT_START = textAlignStart(isRtl());

  const reasonMessage = (code: string | null | undefined) => {
    const resolved = returnEligibilityReasonKey(code);
    return String(t(`orders.returnEligibility.${resolved}`, t("orders.returnEligibility.UNKNOWN")));
  };

  if (!eligibility || !eligibility.eligible) {
    return (
      <Screen edgeTop background={theme.colors.canvas.background} scroll={false}>
        <View style={[styles.header, { paddingTop: insets.top }]}>
          <HeaderBackButton onPress={() => router.back()} />
          <UIText variant="card-title" style={{ flex: 1, textAlign: TEXT_START, marginHorizontal: 12 }}>
            {t("orders.requestReturn", "Request Return")}
          </UIText>
        </View>
        <View style={[styles.centerScreen, { paddingHorizontal: 24 }]}>
          <View style={{ width: 72, height: 72, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.brand.primaryLight }}>
            <Ionicons name="information-circle-outline" size={38} color={theme.colors.brand.primary} />
          </View>
          <UIText variant="card-title" style={{ marginTop: 18, textAlign: "center" }}>{t("orders.returnUnavailable")}</UIText>
          <UIText variant="body-sm" color="secondary" style={{ marginTop: 8, textAlign: "center", lineHeight: 23 }}>
            {eligibilityError ?? reasonMessage(eligibility?.reason)}
          </UIText>
          <Button label={t("common.back")} onPress={() => router.back()} style={{ marginTop: 24 }} />
        </View>
      </Screen>
    );
  }

  const increment = (orderItemId: number, maxQty: number) => {
    setReturnItems(prev => {
      const current = prev[orderItemId] || 0;
      if (current >= maxQty) return prev;
      return { ...prev, [orderItemId]: current + 1 };
    });
  };

  const decrement = (orderItemId: number) => {
    setReturnItems(prev => {
      const current = prev[orderItemId] || 0;
      if (current <= 0) return prev;
      return { ...prev, [orderItemId]: current - 1 };
    });
  };

  const hasItems = Object.values(returnItems).some(qty => qty > 0);

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    if (!hasItems) {
      showErrorSheet(t("orders.returnError", "Error"), t("orders.returnNoItems", "Please select at least one item to return."));
      return;
    }
    if (!reason.trim()) {
      showErrorSheet(t("orders.returnError", "Error"), t("orders.returnNoReason", "Please provide a reason for the return."));
      return;
    }

    try {
      submittingRef.current = true;
      setIsSubmitting(true);
      
      const itemsPayload = Object.entries(returnItems)
        .filter(([_, qty]) => qty > 0)
        .map(([orderItemId, quantity]) => ({
          order_item_id: parseInt(orderItemId, 10),
          quantity
        }));

      const { error } = await supabase.rpc("request_return", {
        p_order_id: id as string,
        p_reason: `${t(`orders.returnReasons.${reason}`)}${details.trim() ? `: ${details.trim()}` : ""}`,
        p_resolution_type: 'PHYSICAL_RETURN',
        p_idempotency_key: submissionKey.current,
        p_items: itemsPayload
      });

      if (error) throw error;
      submissionKey.current = `return-${id}-${Date.now()}`;
      await queryClient.invalidateQueries({ queryKey: ["order", id, "return-eligibility"] });

      showSuccessSheet(
        t("common.success", "Success"),
        t("orders.returnSubmitted", "Your return request has been submitted and is pending review."),
        () => router.back(),
      );

    } catch (e: any) {
      console.error(e);
      showErrorSheet(t("common.error", "Error"), e.message);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Screen edgeTop background={theme.colors.canvas.background} scroll={false}>
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <HeaderBackButton onPress={() => router.back()} />
        <UIText variant="card-title" style={{ flex: 1, textAlign: TEXT_START, marginHorizontal: 12 }}>
          {t("orders.requestReturn", "Request Return")}
        </UIText>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 80 }}>
        <UIText variant="body-sm" color="secondary" style={{ marginBottom: 24, textAlign: TEXT_START }}>
          {t("orders.returnInstructions", "Select the items you wish to return and provide a reason. A pharmacist will review your request shortly.")}
        </UIText>

        <UIText variant="eyebrow" color="tertiary" style={{ marginBottom: 12, textAlign: TEXT_START }}>
          {t("orders.itemsToReturn", "Items to Return")}
        </UIText>

        <View style={{ gap: 12 }}>
          {eligibility.items.map(eItem => {
            const orderItem = order.items.find(i => i.id === eItem.order_item_id);
            if (!orderItem) return null;

            const qty = returnItems[eItem.order_item_id] || 0;
            const isEligible = eItem.eligible && eItem.available_quantity > 0;

            return (
              <View key={eItem.order_item_id} style={[styles.itemCard, { borderColor: theme.colors.border.subtle, opacity: isEligible ? 1 : 0.6 }]}>
                <View style={{ flex: 1, minWidth: 0, paddingRight: 12 }}>
                  <UIText variant="body-sm" weight="bold" numberOfLines={2} style={{ textAlign: TEXT_START }}>
                    {orderItem.name}
                  </UIText>
                  <UIText variant="caption" color="secondary" style={{ textAlign: TEXT_START, marginTop: 4 }}>
                    {isEligible ? t("orders.returnAvailableQuantity", { count: eItem.available_quantity }) : reasonMessage(eItem.reason)}
                  </UIText>
                </View>
                
                {isEligible && (
                  <View style={[styles.stepper, { backgroundColor: theme.colors.canvas.surface }]}>
                    <Pressable onPress={() => decrement(eItem.order_item_id)} style={styles.stepperBtn}>
                      <Ionicons name="remove" size={16} color={theme.colors.text.primary} />
                    </Pressable>
                    <UIText variant="body-sm" weight="bold" style={{ width: 24, textAlign: "center" }}>
                      {qty}
                    </UIText>
                    <Pressable onPress={() => increment(eItem.order_item_id, eItem.available_quantity)} style={styles.stepperBtn}>
                      <Ionicons name="add" size={16} color={theme.colors.text.primary} />
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </View>

        <UIText variant="eyebrow" color="tertiary" style={{ marginTop: 32, marginBottom: 12, textAlign: TEXT_START }}>
          {t("orders.returnReason", "Reason for Return")}
        </UIText>
        
        <View style={styles.reasonInputContainer}>
          {(["DAMAGED", "WRONG_ITEM", "EXPIRY", "QUALITY", "OTHER"] as const).map((code) => (
            <Pressable key={code} style={[styles.reasonChip, reason === code && { backgroundColor: theme.colors.brand.primaryLight, borderColor: theme.colors.brand.primary }]} onPress={() => setReason(code)}>
              <UIText variant="caption" style={{ color: reason === code ? theme.colors.brand.primary : theme.colors.text.primary }}>{String(t(`orders.returnReasons.${code}`))}</UIText>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={details}
          onChangeText={setDetails}
          maxLength={1000}
          multiline
          placeholder={t("orders.returnDetailsPlaceholder")}
          placeholderTextColor={theme.colors.text.muted}
          style={{ marginTop: 16, minHeight: 84, padding: 14, borderWidth: 1, borderRadius: 14, borderColor: theme.colors.border.default, color: theme.colors.text.primary, textAlign: TEXT_START, textAlignVertical: "top" }}
        />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16), backgroundColor: theme.colors.canvas.background, borderTopColor: theme.colors.border.subtle }]}>
        <Button 
          label={t("orders.submitReturn", "Submit Return Request")}
          onPress={handleSubmit}
          loading={isSubmitting}
          disabled={!hasItems || !reason || isSubmitting}
          full
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  centerScreen: { flex: 1, justifyContent: "center", alignItems: "center" },
  header: {
    flexDirection: flexRow(isRtl()),
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 16,
    zIndex: 10,
  },
  itemCard: {
    flexDirection: flexRow(isRtl()),
    alignItems: "center",
    padding: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  stepper: {
    flexDirection: flexRow(isRtl()),
    alignItems: "center",
    borderRadius: 8,
    overflow: "hidden",
  },
  stepperBtn: {
    padding: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  reasonInputContainer: {
    flexDirection: flexRow(isRtl()),
    flexWrap: "wrap",
    gap: 8,
  },
  reasonChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingTop: 16,
    borderTopWidth: 1,
  }
});
