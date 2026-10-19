/**
 * Order Details — /order/[id]
 *
 * Full order view with:
 *   - Sticky header (order ID + status + payment badge)
 *   - Order timeline (contextual to payment method)
 *   - Purchased items (image from product_snapshot or hydrated from products)
 *   - Delivery address
 *   - Payment method card + proof image for manual payments
 *   - Price breakdown
 *
 * Deep link: tapping a product thumbnail navigates to /product/[id]
 *
 * Screen kept under 400 lines by delegating metadata, helpers, and sub-components
 * to src/features/orders/components/OrderDetailHelpers.tsx.
 */

import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
  Platform,
  StyleSheet,
} from "react-native";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { getReceiptSignedUrl, pickPaymentReceiptImage, uploadPaymentReceipt } from "@/features/payment";
import { Image as ExpoImage } from "expo-image";
import { Image as RNImage } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";

import { useOrderDetail } from "@/features/orders/hooks/useOrders";
import { supabase } from "@/lib/supabase";
import { Text as UIText, Badge, PressableScale, useTheme } from "@pharmacy/ui-native";
import { ReorderButton } from "@/features/orders/components/ReorderButton";
import { CancelOrderSheet } from "@/features/orders/components/CancelOrderSheet";
import { formatPrice } from "@/utils/format";
import { FORWARD_CHEVRON, textAlignStart, isRtl, flexRow } from "@/utils/layout";
import { useScreenLayout } from "@/utils/responsive";
import { useAppLanguage } from "@/i18n/LanguageProvider";
import { showErrorSheet, showSuccessSheet } from "@/shared/store/appSheetStore";

import {
  getOrderStatusMeta,
  getPaymentMeta,
  getPaymentStatusDisplay,
  buildTimeline,
  formatDate,
  formatTime,
  DetailSection,
  InfoRow,
  HeaderBackButton,
} from "@/features/orders/components/OrderDetailHelpers";
import { getOrderDetailStyles } from "@/features/orders/components/order-detail.styles";
import { returnEligibilityReasonKey } from "@/features/orders/lib/orderDetailJourney";

const TEXT_START = textAlignStart(isRtl());

// expo-image passes camelCase fetchPriority to the DOM on web, which React
// doesn't recognise. Use RNImage on web to suppress the warning.
function SafeImage({
  source, style, contentFit,
}: {
  source: { uri: string };
  style: object;
  contentFit: "contain" | "cover";
}) {
  if (Platform.OS === "web") return <RNImage source={source} style={style} resizeMode={contentFit} />;
  return <ExpoImage source={source} style={style} contentFit={contentFit} />;
}

// Local StatusVariant "brand" has no direct shared-Badge equivalent — map it.
function badgeVariant(v: "success" | "warning" | "brand" | "error" | "neutral"): "success" | "warning" | "primary" | "error" | "neutral" {
  return v === "brand" ? "primary" : v;
}

export default function OrderDetailScreen(): React.ReactElement {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { language } = useAppLanguage();
  const { pagePad } = useScreenLayout();
  const { theme } = useTheme();
  const styles = useMemo(() => getOrderDetailStyles(theme), [theme]);
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data: order, isLoading, isRefetching, refetch, isError } = useOrderDetail(id);
  const handleRefresh = useCallback(() => { void refetch(); }, [refetch]);
  const [retryingProof, setRetryingProof] = useState(false);
  const retryingProofRef = useRef(false);

  const handleRetryProof = useCallback(async () => {
    if (!order || retryingProofRef.current || !order.transferNumber ||
        !["payment_pending", "pending_payment"].includes(order.status) ||
        !["failed", "rejected"].includes(order.paymentStatus) ||
        !["instapay", "vodafone"].includes(order.paymentMethod ?? "")) return;
    retryingProofRef.current = true;
    setRetryingProof(true);
    try {
      const picked = await pickPaymentReceiptImage();
      if (!picked.ok) {
        if (!picked.cancelled) throw new Error(t("orders.paymentProofPickFailed"));
        return;
      }
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error(t("orders.paymentProofSignInRequired"));
      const path = await uploadPaymentReceipt(auth.user.id, picked.localUri);
      const { error } = await supabase.rpc("submit_manual_payment_proof", {
        p_order_id: order.id,
        p_transfer_number: order.transferNumber,
        p_payment_proof_url: path,
        p_payment_method: order.paymentMethod,
      });
      if (error) throw error;
      await refetch();
      showSuccessSheet(t("common.success"), t("orders.paymentProofResubmitted"));
    } catch (error) {
      showErrorSheet(t("common.error"), error instanceof Error ? error.message : t("orders.paymentProofPickFailed"));
    } finally {
      retryingProofRef.current = false;
      setRetryingProof(false);
    }
  }, [order, refetch, t]);

  // receipts is a private bucket (see receiptUpload.ts) -- order.paymentProofUrl
  // is a bare object path now, resolved to a real signed URL here rather than
  // used directly as an <Image> source.
  const receiptQuery = useQuery({
    queryKey: ["order", id, "receipt-signed-url", order?.paymentProofUrl],
    queryFn: () => getReceiptSignedUrl(order!.paymentProofUrl as string),
    enabled: Boolean(order?.paymentProofUrl),
    staleTime: 240_000,
    retry: 1,
  });
  const returnEligibilityQuery = useQuery({
    queryKey: ["order", id, "return-eligibility"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_return_eligibility", { p_order_id: id as string });
      if (error) throw error;
      return data as { eligible: boolean; reason: string | null };
    },
    enabled: Boolean(id && order?.status === "delivered"),
    staleTime: 15_000,
  });
  const returnsQuery = useQuery({
    queryKey: ["order", id, "returns"],
    queryFn: async () => {
      const { data, error } = await supabase.from("return_requests")
        .select("id,status,reason,created_at")
        .eq("order_id", id as string)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: Boolean(id && order?.status === "delivered"),
    staleTime: 15_000,
  });

  const [actions, setActions] = React.useState<any>(null);
  React.useEffect(() => {
    if (id) {
      supabase.rpc("get_order_actions", { p_order_id: id }).then(({ data }) => setActions(data as any));
    }
  }, [id, order?.status]);

  const [showCancelSheet, setShowCancelSheet] = React.useState(false);
  const handleOrderCancelled = useCallback(() => { void refetch(); }, [refetch]);

  if (isLoading) {
    return (
      <View style={styles.centerScreen}>
        <StatusBar style="dark" />
        <View style={styles.header}>
          <HeaderBackButton onPress={() => router.back()} />
        </View>
        <ActivityIndicator size="large" color={theme.colors.brand.primary} style={{ marginTop: 80 }} />
      </View>
    );
  }

  if (isError || !order) {
    return (
      <View style={styles.centerScreen}>
        <StatusBar style="dark" />
        <View style={styles.header}>
          <HeaderBackButton onPress={() => router.back()} />
        </View>
        <View style={styles.errorState}>
          <Ionicons name="alert-circle-outline" size={48} color={theme.colors.text.muted} />
          <UIText variant="sheet-title" color="secondary" align="center" style={{ marginTop: 16 }}>
            {t("orders.loadError")}
          </UIText>
          <UIText variant="body" color="muted" align="center" style={{ marginTop: 16 }}>
            {t("orders.loadErrorDesc")}
          </UIText>
          <Pressable onPress={handleRefresh} style={styles.retryBtnTouchable} accessibilityRole="button" accessibilityLabel={t("common.retry")}>
            {({ pressed }) => (
              <View style={[styles.retryBtn, pressed && styles.retryBtnPressed]}>
                <UIText variant="body-sm" weight="bold" style={{ color: theme.colors.brand.primary }}>
                  {t("common.retry")}
                </UIText>
              </View>
            )}
          </Pressable>
        </View>
      </View>
    );
  }

  const statusMeta = getOrderStatusMeta(order);
  const pmMeta = getPaymentMeta(order.paymentMethod, theme);
  const psDisplay = getPaymentStatusDisplay(order.paymentStatus, theme, order.paymentMethod, order.status);
  const timeline = buildTimeline(order);
  const shortId = order.id.slice(-8).toUpperCase();
  const isManualPay = order.paymentMethod && order.paymentMethod !== "cod";
  const address = order.address;
  const formattedAddress =
    address.formatted ??
    [
      address.street,
      address.building && t("orders.building", { n: address.building }),
      address.floor && t("orders.floor", { n: address.floor }),
      address.apartment && t("orders.apt", { n: address.apartment }),
      address.city,
    ]
      .filter(Boolean)
      .join(language === "en" ? ", " : "، ");

  const TRACKABLE_STATUSES = new Set([
    "driver_assigned",
    "driver_accepted",
    "out_for_delivery",
    "picked_up",
    "shipped",
    "driver_accepted",
  ]);
  const isTrackable = TRACKABLE_STATUSES.has(order.status);
  const driverMoving = ["out_for_delivery", "picked_up", "shipped"].includes(order.status);

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <Animated.View entering={FadeIn.duration(240)} style={[styles.header, { paddingTop: 8 }]}>
        <HeaderBackButton onPress={() => router.back()} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <UIText variant="eyebrow" color="tertiary" style={styles.headerEyebrow}>
            {t("orders.eyebrow")}
          </UIText>
          <UIText variant="card-title" style={styles.headerOrderId}>{t("orders.orderDetail")}</UIText>
        </View>
      </Animated.View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: pagePad, paddingBottom: insets.bottom + 32 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={handleRefresh}
            tintColor={theme.colors.brand.primary}
            colors={[theme.colors.brand.primary]}
          />
        }>

        <Animated.View entering={FadeInDown.delay(30).duration(320)} style={styles.summaryCard}>
          <View style={[styles.summaryTop, { flexDirection: flexRow(isRtl()) }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <UIText variant="eyebrow" color="tertiary" style={{ textAlign: TEXT_START }}>{t("order.orderId")}</UIText>
              <UIText variant="h3" weight="black" style={[styles.summaryOrderId, { color: theme.colors.text.primary }]}>#{shortId}</UIText>
            </View>
            <View style={[styles.summaryStatusIcon, { backgroundColor: theme.colors.brand.primaryLight }]}>
              <Ionicons name={statusMeta.icon} size={21} color={theme.colors.brand.primary} />
            </View>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: theme.colors.border.default }]} />
          <View style={[styles.summaryBottom, { flexDirection: flexRow(isRtl()) }]}>
            <View style={{ flex: 1 }}><UIText variant="caption" color="secondary" style={{ textAlign: TEXT_START }}>{formatDate(order.createdAt, language)} · {formatTime(order.createdAt, language)}</UIText></View>
            <Badge variant={badgeVariant(statusMeta.variant)} label={t(statusMeta.labelKey)} />
          </View>
        </Animated.View>

        {isTrackable && (
            <Pressable
              onPress={() =>
                router.push(
                  `/order/track/${order.id}` as never,
                )
              }
              style={({ pressed }) => [
                { backgroundColor: "#086F63" },
                trackBtnStyles.btn,
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
              ]}
              accessibilityRole="button"
              accessibilityLabel={driverMoving ? t("tracking.trackDriverBtn", "Track Driver") : t("order.trackTitle")}
            >
              <View style={trackBtnStyles.iconWell}><Ionicons name="navigate" size={21} color="#FFFFFF" /></View>
              <View style={{ flex: 1 }}>
                <UIText variant="body" weight="bold" style={{ color: "#FFFFFF", textAlign: TEXT_START }}>{driverMoving ? t("tracking.trackDriverBtn", "Track Driver") : t("order.trackTitle")}</UIText>
                <UIText variant="caption" style={{ color: "#D9F5F1", textAlign: TEXT_START }}>{driverMoving ? t("orders.trackDriverHint") : t("order.trackingStartsOnDispatch")}</UIText>
              </View>
              <Ionicons name={FORWARD_CHEVRON} size={18} color="#FFFFFF" />
            </Pressable>
        )}

        <DetailSection title={t("orders.timeline")} icon="git-branch-outline" delay={60}>
          {timeline.map((step, i) => (
            <View key={step.key} style={styles.timelineRow}>
              <View style={styles.timelineLeft}>
                <View style={[styles.timelineDot, step.done ? styles.timelineDotDone : styles.timelineDotPending, step.state === "current" && styles.timelineDotCurrent, step.state === "failed" && { backgroundColor: theme.colors.status.error, borderColor: theme.colors.status.error }]}>
                  <Ionicons name={step.icon} size={13} color={step.done || step.state === "failed" ? theme.colors.text.inverse : theme.colors.text.muted} />
                </View>
                {i < timeline.length - 1 && (
                  <View style={[styles.timelineLine, step.done && styles.timelineLineDone]} />
                )}
              </View>
              <UIText
                variant="body-sm"
                weight={step.state === "current" || step.state === "failed" ? "bold" : "regular"}
                style={[
                  styles.timelineText,
                  { color: step.state === "failed" ? theme.colors.status.error : step.state === "current" || step.done ? theme.colors.text.primary : theme.colors.text.muted },
                ]}>
                {t(step.labelKey)}
              </UIText>
            </View>
          ))}
        </DetailSection>

        {order.items.length > 0 && (
          <DetailSection title={t("orders.itemsSection")} icon="bag-outline" delay={120}>
            {order.items.map((item) => (
              <Pressable
                key={item.productId}
                style={styles.itemCardTouchable}
                onPress={() => router.push(`/product/${item.productId}`)}
                accessibilityRole="button"
                accessibilityLabel={item.name}>
                {({ pressed }) => (
                  <View style={[styles.itemCard, pressed && styles.itemCardPressed]}>
                    {item.imageUrl ? (
                      <SafeImage source={{ uri: item.imageUrl }} style={styles.itemImage} contentFit="contain" />
                    ) : (
                      <View style={[styles.itemImage, styles.itemImagePlaceholder]}>
                        <Ionicons name="medkit-outline" size={22} color={theme.colors.text.muted} />
                      </View>
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <UIText variant="body-sm" weight="bold" style={styles.itemTitle} numberOfLines={2}>
                        {item.name || t("orders.noItems")}
                      </UIText>
                      <View style={styles.itemMeta}>
                        <UIText variant="caption" color="secondary">{t("orders.qty", { count: item.quantity })}</UIText>
                        <UIText variant="caption" weight="bold" style={[styles.itemPrice, { color: theme.colors.brand.primary }]}>
                          {formatPrice(item.price, language)}
                        </UIText>
                      </View>
                    </View>
                    <Ionicons name={FORWARD_CHEVRON} size={14} color={theme.colors.text.muted} />
                  </View>
                )}
              </Pressable>
            ))}
          </DetailSection>
        )}

        <DetailSection title={t("orders.addressSection")} icon="location-outline" delay={180}>
          <View style={styles.addressCard}>
            <View style={styles.addressRow}>
              <Ionicons name="person-outline" size={14} color={theme.colors.brand.primary} />
              <UIText variant="body-sm" weight="bold" style={styles.addressText}>{address.name}</UIText>
            </View>
            <View style={styles.addressRow}>
              <Ionicons name="call-outline" size={14} color={theme.colors.brand.primary} />
              <UIText variant="body-sm" style={styles.addressText}>{address.phone}</UIText>
            </View>
            <View style={[styles.addressRow, { alignItems: "flex-start" }]}>
              <Ionicons name="map-outline" size={14} color={theme.colors.brand.primary} style={{ marginTop: 4 }} />
              <UIText variant="body-sm" style={[styles.addressText, { flex: 1 }]} numberOfLines={3}>
                {formattedAddress}
              </UIText>
            </View>
          </View>

        </DetailSection>

        {order.status === "cancelled" && order.cancellationReason ? (
          <DetailSection title={t("orders.cancelReasonsLabel", "سبب الإلغاء")} icon="information-circle-outline" delay={300}>
            <UIText variant="body-sm" style={{ textAlign: TEXT_START }}>
              {t(`orders.cancelReasons.${order.cancellationReason}`, order.cancellationReason)}
            </UIText>
            {order.cancelledAt ? (
              <UIText variant="caption" color="secondary" style={{ textAlign: TEXT_START, marginTop: 8 }}>
                {formatDate(order.cancelledAt, language)} · {formatTime(order.cancelledAt, language)}
              </UIText>
            ) : null}
          </DetailSection>
        ) : null}

        <DetailSection title={t("checkout.paymentSection")} icon="card-outline" delay={240}>
          <View style={[styles.paymentCard, { backgroundColor: pmMeta.bg }]}>
            <View style={styles.paymentIconBox}>
              <Ionicons name={pmMeta.icon} size={20} color={pmMeta.color} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <UIText variant="body-sm" weight="bold" style={{ color: pmMeta.color, textAlign: TEXT_START }}>
                {t(pmMeta.labelKey)}
              </UIText>
              <View style={styles.paymentStatusRow}>
                <Ionicons name={psDisplay.icon} size={12} color={psDisplay.color} />
                <UIText variant="caption" style={{ color: psDisplay.color }}>
                  {t(psDisplay.labelKey)}
                </UIText>
              </View>
            </View>
          </View>

          {order.paymentStatus === "failed" && order.failureReason ? (
            <UIText variant="caption" style={{ color: theme.colors.status.error, textAlign: TEXT_START, marginTop: 10 }}>
              {order.failureReason}
            </UIText>
          ) : null}

          {isManualPay && ["payment_pending", "pending_payment"].includes(order.status) &&
            ["failed", "rejected"].includes(order.paymentStatus) && order.transferNumber ? (
              <PressableScale
                scaleTo={0.98}
                onPress={() => void handleRetryProof()}
                disabled={retryingProof}
                accessibilityRole="button"
                style={{ marginTop: 12, padding: 13, borderRadius: 14, backgroundColor: theme.colors.brand.primaryLight, alignItems: "center", opacity: retryingProof ? 0.6 : 1 }}>
                <UIText variant="body-sm" weight="bold" style={{ color: theme.colors.brand.primary }}>
                  {t("orders.retryPaymentProof")}
                </UIText>
              </PressableScale>
            ) : null}

          {isManualPay && order.transferNumber && (
            <View style={styles.transferRow}>
              <UIText variant="caption" color="tertiary">{t("orders.transferNumber")}</UIText>
              <UIText variant="body-sm" weight="bold" style={{ textAlign: "left" }}>
                {order.transferNumber}
              </UIText>
            </View>
          )}

          {isManualPay && order.paymentProofUrl && (
            <View style={styles.proofContainer}>
              <UIText
                variant="eyebrow"
                color="tertiary"
                style={{ marginBottom: 4, textAlign: TEXT_START }}>
                {t("orders.paymentProof")}
              </UIText>
              {receiptQuery.isLoading ? (
                <View style={[styles.proofImage, { alignItems: "center", justifyContent: "center" }]}>
                  <ActivityIndicator size="small" color={theme.colors.brand.primary} />
                </View>
              ) : receiptQuery.data ? (
                <SafeImage source={{ uri: receiptQuery.data }} style={styles.proofImage} contentFit="cover" />
              ) : (
                <View style={[styles.proofImage, { alignItems: "center", justifyContent: "center" }]}>
                  <UIText variant="caption" color="tertiary">{t("orders.paymentProofUnavailable", "Image unavailable")}</UIText>
                </View>
              )}
            </View>
          )}
        </DetailSection>

        <DetailSection title={t("orders.priceSection")} icon="receipt-outline" delay={300}>
          <InfoRow label={t("checkout.subtotalRow", { count: order.items.length })} value={formatPrice(order.subtotal, language)} />
          <View style={styles.priceDivider} />
          <InfoRow
            label={t("checkout.deliveryRow")}
            value={order.delivery === 0 ? t("common.free") : formatPrice(order.delivery, language)}
            valueColor={order.delivery === 0 ? theme.colors.status.success : undefined}
          />
          {(order.discountTotal ?? 0) > 0 && (
            <InfoRow
              label={t("checkout.discountRow")}
              value={`−${formatPrice(order.discountTotal ?? 0, language)}`}
              valueColor={theme.colors.status.success}
            />
          )}
          <View style={styles.priceDividerSpaced} />
          <View style={styles.totalRow}>
            <UIText variant="body" weight="extrabold" color="primary" style={styles.totalLabel}>
              {t("orders.total")}
            </UIText>
            <UIText
              variant="card-title"
              weight="black"
              style={[styles.totalValueText, { color: theme.colors.text.primary, letterSpacing: -0.4 }]}>
              {formatPrice(order.total, language)}
            </UIText>
          </View>
        </DetailSection>

        {order.address.notes ? (
          <DetailSection title={t("orders.notesSection")} icon="chatbubble-outline" delay={360}>
            <UIText variant="body-sm" color="secondary" style={{ lineHeight: 22, textAlign: TEXT_START }}>
              {order.address.notes}
            </UIText>
          </DetailSection>
        ) : null}
      <View style={{ paddingVertical: 24, gap: 12 }}>
        <ReorderButton items={order.items} />

        {returnsQuery.data && returnsQuery.data.length > 0 ? (
          <View style={{ padding: 16, borderRadius: 16, backgroundColor: theme.colors.brand.primaryLight, gap: 6 }}>
            <UIText variant="body-sm" weight="bold" style={{ textAlign: TEXT_START }}>{t("orders.returnHistoryTitle")}</UIText>
            {returnsQuery.data.map((request) => (
              <View key={request.id} style={{ gap: 3 }}>
                <UIText variant="caption" style={{ color: theme.colors.brand.primary, textAlign: TEXT_START }}>
                  {String(t(`orders.returnStatuses.${request.status}`, request.status))}
                </UIText>
                <UIText variant="caption" color="secondary" style={{ textAlign: TEXT_START }}>{request.reason}</UIText>
              </View>
            ))}
          </View>
        ) : null}
        
        {actions?.cancel?.allowed && (
          <PressableScale
            scaleTo={0.98}
            onPress={() => setShowCancelSheet(true)}
            accessibilityRole="button"
            accessibilityLabel={t("orders.cancelOrder", "Cancel Order")}
            style={{
              flexDirection: flexRow(isRtl()),
              alignItems: "center",
              gap: 12,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: `${theme.colors.status.error}30`,
              backgroundColor: `${theme.colors.status.error}0D`,
              paddingVertical: 12,
              paddingHorizontal: 14,
            }}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: `${theme.colors.status.error}1A`,
              }}
            >
              <Ionicons name="close-circle" size={20} color={theme.colors.status.error} />
            </View>
            <View style={{ flex: 1 }}>
              <UIText variant="body-sm" weight="bold" style={{ color: theme.colors.status.error, textAlign: TEXT_START }}>
                {t("orders.cancelOrder", "Cancel Order")}
              </UIText>
              <UIText variant="caption" color="muted" style={{ textAlign: TEXT_START }}>
                {t("orders.cancelOrderHint", "Available until the pharmacy starts preparing it")}
              </UIText>
            </View>
            <Ionicons name={FORWARD_CHEVRON} size={18} color={theme.colors.status.error} />
          </PressableScale>
        )}

        {actions?.return?.allowed && returnEligibilityQuery.data?.eligible && (
          <Pressable 
            onPress={() => router.push(`/(customer)/(account)/order/${id}/return`)}
            style={({ pressed }) => [
              {
                paddingVertical: 14,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: theme.colors.brand.primary,
                alignItems: "center",
                opacity: pressed ? 0.8 : 1,
              }
            ]}
          >
            <UIText variant="body-sm" weight="bold" style={{ color: theme.colors.brand.primary }}>
              {t("orders.requestReturn", "Request Return")}
            </UIText>
          </Pressable>
        )}
        {actions?.return?.allowed && returnEligibilityQuery.data && !returnEligibilityQuery.data.eligible ? (
          <View style={{ padding: 14, borderRadius: 12, backgroundColor: theme.colors.canvas.surfaceMuted }}>
            <UIText variant="body-sm" weight="bold" style={{ textAlign: TEXT_START }}>{t("orders.returnUnavailable")}</UIText>
            <UIText variant="caption" color="secondary" style={{ marginTop: 4, textAlign: TEXT_START }}>
              {t(`orders.returnEligibility.${returnEligibilityReasonKey(returnEligibilityQuery.data.reason)}`, t("orders.returnEligibility.UNKNOWN"))}
            </UIText>
          </View>
        ) : null}
      </View>
      </ScrollView>

      <CancelOrderSheet
        visible={showCancelSheet}
        orderId={id as string}
        reasonCodes={actions?.cancel?.reasons}
        orderShortId={shortId}
        itemCount={order.items.length}
        total={order.total}
        onDismiss={() => setShowCancelSheet(false)}
        onCancelled={handleOrderCancelled}
      />
    </View>
  );
}

const trackBtnStyles = StyleSheet.create({
  btn: {
    flexDirection: flexRow(isRtl()),
    alignItems: "center",
    gap: 13,
    borderRadius: 18,
    minHeight: 76,
    paddingVertical: 14,
    paddingHorizontal: 16,
    shadowColor: "#086F63",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 3,
  },
  iconWell: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.17)" },
});
