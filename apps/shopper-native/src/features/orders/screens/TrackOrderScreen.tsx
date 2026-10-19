import React, { useMemo, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View, Linking, Dimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { LeafletMap } from "@/shared/leafletMap/LeafletMap";
import { pinMarkerHtml } from "@/shared/leafletMap/html";
import type { LeafletMapRef, MapMarkerSpec } from "@/shared/leafletMap/types";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { useSharedValue, withRepeat, withTiming, useAnimatedStyle } from "react-native-reanimated";
import { useTranslation } from "react-i18next";

import { useOrderTracking } from "../hooks/useOrderTracking";
import { useOrderTrackingRealtime } from "../hooks/useOrderTrackingRealtime";
import { useOrderDetail } from "../hooks/useOrders";
import { useBranches } from "@/features/delivery/branches/useBranches";
import { isLiveDriverLocation, trackingPhaseForStatus } from "../lib/trackingState";
import { mapOrderStatus } from "../lib/statusMap";
import { Text as UIText } from "@pharmacy/ui-native";
import { useTheme, type NativeTheme } from "@pharmacy/ui-native";
import { theme as legacyTheme } from "@pharmacy/design-tokens";
import { flexRow, isRtl, textAlignStart, BACK_CHEVRON, FORWARD_CHEVRON } from "@/utils/layout";

const IS_RTL = isRtl();
const TEXT_START = textAlignStart(IS_RTL);
type IoniconsName = React.ComponentProps<typeof Ionicons>["name"];
const HOME_MARK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11 12 4l9 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-6h4v6"/></svg>';
const PHARMACY_MARK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round"><path d="M12 3v18M3 12h18"/></svg>';

function courierMarkerHtml(color: string): string {
  return `<div style="width:48px;height:48px;border-radius:24px;background:${color};border:3px solid #fff;box-shadow:0 4px 14px #102c3860;display:flex;align-items:center;justify-content:center;">
    <svg width="30" height="30" viewBox="0 0 48 48" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="11" cy="33" r="6"/><circle cx="37" cy="33" r="6"/>
      <path d="M11 33l8-13h10l8 13M18 20l-3-5h10M29 20l4-7h5M18 33h10l-5-11"/>
    </svg>
  </div>`;
}

const STATUS_STEPS = [
  { status: "placed", icon: "receipt-outline" as IoniconsName, labelKey: "order.statusPlaced" },
  { status: "preparing", icon: "cube-outline" as IoniconsName, labelKey: "order.statusPreparing" },
  { status: "ready", icon: "checkmark-done-outline" as IoniconsName, labelKey: "order.statusReady" },
  { status: "assigned", icon: "bicycle-outline" as IoniconsName, labelKey: "order.statusDriverAssigned" },
  { status: "out_for_delivery", icon: "bicycle-outline" as IoniconsName, labelKey: "order.statusOutForDelivery" },
  { status: "delivered", icon: "home-outline" as IoniconsName, labelKey: "order.statusDelivered" },
];


// ─── Helpers ────────────────────────────────────────────────────────────────

function timeAgo(iso: string, t: (k: string, opts?: Record<string, unknown>) => string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return t("order.updatedNow", { defaultValue: "Updated just now" });
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return t("order.updatedMinutesAgo", { defaultValue: `Updated ${mins}m ago`, count: mins });
  const hrs = Math.floor(mins / 60);
  return t("order.updatedHoursAgo", { defaultValue: `Updated ${hrs}h ago`, count: hrs });
}

/** Test-account labels are operational metadata, never a customer-facing name. */
function publicDriverName(name: string | null | undefined): string | null {
  if (!name || /\[(?:QA|TEST)\]|^(?:qa|test)(?:\b|[._-])/i.test(name)) return null;
  return name.trim() || null;
}

// ─── Timeline step ──────────────────────────────────────────────────────────

function TimelineStep({ step, isCompleted, isCurrent, isLast }: { step: { status: string; icon: IoniconsName; labelKey: string }; isCompleted: boolean; isCurrent: boolean; isLast: boolean }) {
  const { theme } = useTheme();
  const styles = useMemo(() => getStyles(theme), [theme]);
  const { t } = useTranslation();

  const pulse = useSharedValue(1);
  React.useEffect(() => {
    if (isCurrent) {
      pulse.value = withRepeat(withTiming(1.3, { duration: 1000 }), -1, true);
    } else {
      pulse.value = 1;
    }
  }, [isCurrent, pulse]);

  const animatedDotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  const iconColor = isCompleted || isCurrent ? theme.colors.canvas.background : theme.colors.text.muted;
  const bgColor = isCompleted ? theme.colors.status.success : isCurrent ? theme.colors.brand.primary : theme.colors.border.default;

  return (
    <View style={[styles.stepContainer, { flexDirection: flexRow(IS_RTL) }]}>
      <View style={styles.stepIndicator}>
        <Animated.View style={[styles.stepDot, { backgroundColor: bgColor }, isCurrent && glowStyle(theme.colors.brand.primary), animatedDotStyle]}>
          <Ionicons name={step.icon} size={16} color={iconColor} />
        </Animated.View>
        {!isLast && (
          <View style={[styles.stepLine, { backgroundColor: isCompleted ? theme.colors.status.success : theme.colors.border.default }]} />
        )}
      </View>
      <View style={styles.stepContent}>
        <UIText style={[styles.stepLabel, { color: isCompleted || isCurrent ? theme.colors.text.primary : theme.colors.text.secondary, textAlign: TEXT_START }]}>
          {t(step.labelKey, { defaultValue: step.status })}
        </UIText>
        {isCurrent && (
          <UIText style={[styles.stepSublabel, { color: theme.colors.brand.primary, textAlign: TEXT_START }]}>
            {t("order.inProgress", { defaultValue: "In Progress..." })}
          </UIText>
        )}
      </View>
    </View>
  );
}

function glowStyle(color: string) {
  return {
    shadowColor: color,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
  };
}

// ─── Loading skeleton ───────────────────────────────────────────────────────

function TrackSkeleton() {
  const { theme } = useTheme();
  const styles = useMemo(() => getStyles(theme), [theme]);
  const { t } = useTranslation();
  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.canvas.surface }]}>
      <StatusBar style="dark" backgroundColor={theme.colors.canvas.surface} />
      <View style={[styles.header, { paddingTop: 8, backgroundColor: theme.colors.canvas.surface, borderBottomColor: theme.colors.border.default }]}>
        <UIText style={[styles.title, { color: theme.colors.text.primary }]}>{t("order.trackTitle")}</UIText>
      </View>
      <View style={[styles.mapEmpty, { flex: 1, backgroundColor: theme.colors.canvas.surfaceMuted }]}>
        <Ionicons name="map-outline" size={34} color={theme.colors.text.muted} />
        <UIText style={[styles.emptyText, { color: theme.colors.text.secondary }]}>{t("order.trackLoading")}</UIText>
      </View>
      <View style={[styles.bottomSheet, { height: 235, backgroundColor: theme.colors.canvas.surface, borderColor: theme.colors.border.default }]}>
        <View style={[styles.sheetHandle, { backgroundColor: theme.colors.border.default, marginTop: 12 }]} />
        <View style={[styles.skelBlock, { height: 13, width: 90, backgroundColor: theme.colors.canvas.surfaceMuted }]} />
        <View style={[styles.skelBlock, { height: 25, width: "68%", backgroundColor: theme.colors.canvas.surfaceMuted }]} />
        <View style={[styles.skelBlock, { height: 5, width: "100%", backgroundColor: theme.colors.canvas.surfaceMuted }]} />
      </View>
    </View>
  );
}

// ─── Error state ────────────────────────────────────────────────────────────

function TrackErrorState({ onRetry, onBack }: { onRetry: () => void; onBack: () => void }) {
  const { theme } = useTheme();
  const styles = useMemo(() => getStyles(theme), [theme]);
  const { t } = useTranslation();
  return (
    <View style={[styles.errorRoot, { backgroundColor: theme.colors.canvas.background }]}>
      <StatusBar style="dark" backgroundColor={theme.colors.canvas.background} />
      <Pressable onPress={onBack} style={styles.errorBack} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("common.back")}>
        <Ionicons name={BACK_CHEVRON} size={22} color={theme.colors.text.primary} />
      </Pressable>
      <View style={[styles.errorIconWell, { backgroundColor: `${theme.colors.status.error}14` }]}>
        <Ionicons name="cloud-offline-outline" size={32} color={theme.colors.status.error} />
      </View>
      <UIText style={[styles.errorTitle, { color: theme.colors.text.primary }]}>
        {t("order.trackErrorTitle", { defaultValue: "Couldn't load tracking" })}
      </UIText>
      <UIText style={[styles.errorBody, { color: theme.colors.text.secondary }]}>
        {t("order.trackErrorBody", { defaultValue: "Check your connection and try again." })}
      </UIText>
      <Pressable onPress={onRetry} style={[styles.errorRetry, { backgroundColor: theme.colors.brand.primary }]} accessibilityRole="button" accessibilityLabel={t("common.retry", { defaultValue: "Retry" })}>
        <Ionicons name="refresh" size={16} color="#fff" />
        <UIText style={styles.errorRetryText}>{t("common.retry", { defaultValue: "Retry" })}</UIText>
      </Pressable>
    </View>
  );
}

// ─── Screen ─────────────────────────────────────────────────────────────────

export default function TrackOrderScreen() {
  const { theme } = useTheme();
  const styles = useMemo(() => getStyles(theme), [theme]);
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const mapRef = useRef<LeafletMapRef>(null);
  const [now, setNow] = React.useState(Date.now());
  const [expanded, setExpanded] = React.useState(false);

  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const { data: track, isLoading, isError, isFetching, refetch } = useOrderTracking(id as string);
  useOrderTrackingRealtime(id as string);
  const { data: orderDetail } = useOrderDetail(id as string);
  const { data: branches } = useBranches();

  const currentStepIndex = useMemo(() => {
    if (!track) return 0;
    const phase = trackingPhaseForStatus(track.order.status);
    if (phase === "cancelled" || phase === "archived") return -1;
    const status = phase === "on_the_way" ? "out_for_delivery" : phase;
    return STATUS_STEPS.findIndex(s => s.status === status);
  }, [track]);

  const phase = trackingPhaseForStatus(track?.order.status ?? "pending");
  const terminal = phase === "delivered" || phase === "cancelled" || phase === "archived";
  const deliveryUnderway = phase === "on_the_way";
  const destination = track?.order.customer_lat != null && track.order.customer_lng != null
    ? { latitude: track.order.customer_lat, longitude: track.order.customer_lng }
    : null;
  const liveLocation = deliveryUnderway && isLiveDriverLocation(track?.location?.captured_at, now)
    ? track?.location : null;
  const driverPos = liveLocation
    ? { latitude: liveLocation.lat, longitude: liveLocation.lng }
    : null;
  const branch = branches?.find(item => item.id === orderDetail?.branchId);
  const pharmacyPos = branch ? { latitude: branch.lat, longitude: branch.lng } : null;
  const mapCenter = driverPos ?? destination ?? pharmacyPos;
  const statusView = mapOrderStatus(track?.order.status ?? "pending", t);
  const driverName = publicDriverName(track?.driver?.first_name);
  const frameLocations = (deliveryUnderway && driverPos ? [driverPos, destination] : [pharmacyPos, destination])
    .filter((point): point is { latitude: number; longitude: number } => Boolean(point));
  const locationLabel = terminal ? statusView.label
    : isError ? t("order.trackingOffline")
    : !deliveryUnderway ? statusView.label
    : liveLocation ? t("order.liveDriverLocation")
    : track?.last_location_at ? t("order.driverLocationStale")
    : t("order.mapPending");

  const recenterMap = () => {
    if (frameLocations.length >= 2) {
      mapRef.current?.fitToCoordinates(frameLocations, 76);
    } else if (mapCenter) {
      mapRef.current?.animateToRegion({ ...mapCenter, zoom: 14 }, 350);
    }
  };

  React.useEffect(() => {
    if (!mapCenter) return;
    recenterMap();
  // Reframe when the relevant locations or the sheet size change, not on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverPos?.latitude, driverPos?.longitude, destination?.latitude, destination?.longitude, pharmacyPos?.latitude, pharmacyPos?.longitude, expanded]);

  const navyColor = theme.colors.pharmacy.navy;
  const brandColor = theme.colors.brand.primary;
  const trackMarkers: MapMarkerSpec[] = useMemo(() => {
    const list: MapMarkerSpec[] = [];
    if (pharmacyPos) {
      list.push({
        id: "pharmacy", coordinate: pharmacyPos,
        html: pinMarkerHtml(brandColor, PHARMACY_MARK),
        width: 34, height: 42, anchorX: 0.5, anchorY: 1, zIndexOffset: 5,
      });
    }
    if (destination) {
      list.push({
        id: "destination",
        coordinate: destination,
        html: pinMarkerHtml(navyColor, HOME_MARK),
        width: 34, height: 42, anchorX: 0.5, anchorY: 1, zIndexOffset: 10,
      });
    }
    if (driverPos) {
      list.push({
        id: "driver",
        coordinate: driverPos,
        html: courierMarkerHtml(brandColor),
        width: 48, height: 48, anchorX: 0.5, anchorY: 0.5, zIndexOffset: 20,
      });
    }
    return list;
  }, [pharmacyPos?.latitude, pharmacyPos?.longitude, destination?.latitude, destination?.longitude, driverPos?.latitude, driverPos?.longitude, navyColor, brandColor]);

  if (isLoading) return <TrackSkeleton />;
  if (!track) return <TrackErrorState onRetry={() => void refetch()} onBack={() => router.back()} />;

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.canvas.surface }]}>
      <StatusBar style="dark" backgroundColor={theme.colors.canvas.surface} />
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 8) + 4, backgroundColor: theme.colors.canvas.surface, borderBottomColor: theme.colors.border.default, flexDirection: flexRow(IS_RTL) }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel={t("common.back") }>
          <Ionicons name={BACK_CHEVRON} size={23} color={theme.colors.text.primary} />
        </Pressable>
        <View style={{ flex: 1, alignItems: "center" }}>
          <UIText style={[styles.title, { color: theme.colors.text.primary }]}>{t("order.trackTitle")}</UIText>
          <UIText style={[styles.orderNumber, { color: theme.colors.text.secondary }]}>#{id?.slice(-8).toUpperCase()}</UIText>
        </View>
        <Pressable onPress={() => void refetch()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel={t("common.retry")}>
          <Ionicons name="refresh-outline" size={21} color={theme.colors.text.primary} />
        </Pressable>
      </View>

      <View style={[styles.mapArea, { backgroundColor: theme.colors.canvas.surfaceMuted }]}>
        {mapCenter ? (
          <LeafletMap
            ref={mapRef}
            initialRegion={{ ...mapCenter, zoom: 14 }}
            markers={trackMarkers}
            onReady={recenterMap}
            polyline={null}
            zoomControl={false}
            interactive
            style={StyleSheet.absoluteFill}
            testID="customer-tracking-map"
          />
        ) : (
          <View style={styles.mapEmpty}>
            <Ionicons name="map-outline" size={34} color={theme.colors.text.muted} />
            <UIText style={[styles.emptyText, { color: theme.colors.text.secondary }]}>{t("order.mapPending")}</UIText>
          </View>
        )}
        <Pressable onPress={isError ? () => void refetch() : undefined} style={[styles.locationChip, { backgroundColor: theme.colors.canvas.surface, flexDirection: flexRow(IS_RTL) }]} accessibilityRole={isError ? "button" : undefined}>
          <View style={[styles.liveDot, { backgroundColor: liveLocation ? theme.colors.status.success : theme.colors.status.warning }]} />
          <UIText style={[styles.locationText, { color: theme.colors.text.primary }]} numberOfLines={2}>
            {locationLabel}
          </UIText>
          {isFetching && <Ionicons name="sync-outline" size={15} color={theme.colors.text.secondary} />}
        </Pressable>
        {mapCenter && (
          <Pressable
            style={[styles.mapBtn, { backgroundColor: theme.colors.canvas.surface }]}
            onPress={recenterMap}
            accessibilityRole="button"
            accessibilityLabel={t("order.recenterMap")}
          >
            <Ionicons name="scan-outline" size={22} color={theme.colors.brand.primary} />
          </Pressable>
        )}
      </View>

      <View style={[styles.bottomSheet, { height: expanded ? Math.min(Dimensions.get("window").height * 0.62, 560) : (track.driver && !terminal ? 302 : 235) + insets.bottom, paddingBottom: insets.bottom + 8, backgroundColor: theme.colors.canvas.surface, borderColor: theme.colors.border.default }]}>
        <Pressable onPress={() => setExpanded(value => !value)} accessibilityRole="button" accessibilityLabel={expanded ? t("order.collapseDetails") : t("order.expandDetails")} style={styles.sheetHandlePress}>
          <View style={[styles.sheetHandle, { backgroundColor: theme.colors.border.default }]} />
          <View style={[styles.sheetHeading, { flexDirection: flexRow(IS_RTL) }]}>
            <View style={{ flex: 1 }}>
              <UIText style={[styles.sheetEyebrow, { color: theme.colors.brand.primary, textAlign: TEXT_START }]}>{t("order.deliveryJourney")}</UIText>
              <UIText style={[styles.sheetStatus, { color: theme.colors.text.primary, textAlign: TEXT_START }]}>{statusView.label}</UIText>
            </View>
            <View style={[styles.stageBadge, { backgroundColor: `${brandColor}13` }]}>
              <Ionicons name={statusView.icon} size={22} color={brandColor} />
            </View>
          </View>
        </Pressable>
        <View style={[styles.progressRail, { flexDirection: flexRow(IS_RTL) }]} accessibilityLabel={`${Math.max(0, currentStepIndex + 1)} / ${STATUS_STEPS.length}`}>
          {STATUS_STEPS.map((step, index) => (
            <View key={step.status} style={[styles.progressSegment, { backgroundColor: currentStepIndex >= index ? brandColor : theme.colors.border.default }]} />
          ))}
        </View>
        <View style={[styles.sheetMeta, { flexDirection: flexRow(IS_RTL) }]}>
          <Ionicons name="location-outline" size={17} color={theme.colors.text.secondary} />
          <UIText style={[styles.sheetMetaText, { color: theme.colors.text.secondary }]} numberOfLines={2}>
            {terminal ? statusView.label : !deliveryUnderway ? t("order.trackingStartsOnDispatch") : liveLocation && track.last_location_at ? `${t("order.lastUpdate")}: ${timeAgo(track.last_location_at, t)}` : track.last_location_at ? `${t("order.driverLocationStale")} · ${timeAgo(track.last_location_at, t)}` : t("order.mapPending")}
          </UIText>
          <Pressable onPress={() => void refetch()} accessibilityRole="button" accessibilityLabel={t("common.retry") }>
            <Ionicons name="refresh" size={19} color={brandColor} />
          </Pressable>
        </View>

        {track.driver && !terminal && (
          <View style={[styles.driverStrip, { borderColor: theme.colors.border.default, flexDirection: flexRow(IS_RTL) }]}>
            <View style={[styles.driverAvatar, { backgroundColor: theme.colors.brand.primaryLight }]}><Ionicons name="bicycle" size={22} color={brandColor} /></View>
            <View style={{ flex: 1, paddingHorizontal: 10 }}>
              <UIText style={[styles.driverName, { color: theme.colors.text.primary, textAlign: TEXT_START }]} numberOfLines={1}>{driverName ?? t("order.driverAssigned")}</UIText>
              <UIText style={[styles.driverStatus, { color: theme.colors.text.secondary, textAlign: TEXT_START }]}>{deliveryUnderway ? t("order.driverOnWayToYou") : t("order.driverAssigned")}</UIText>
            </View>
            {!!track.driver.phone && (
              <Pressable onPress={() => void Linking.openURL(`tel:${track.driver!.phone}`)} style={[styles.callBtn, { backgroundColor: `${brandColor}13` }]} accessibilityRole="button" accessibilityLabel={t("order.callDriver")}>
                <Ionicons name="call-outline" size={20} color={brandColor} />
              </Pressable>
            )}
          </View>
        )}

        {!expanded && (
          <Pressable onPress={() => setExpanded(true)} style={[styles.expandRow, { flexDirection: flexRow(IS_RTL) }]} accessibilityRole="button" accessibilityLabel={t("order.expandDetails")}>
            <UIText style={{ color: brandColor, fontFamily: legacyTheme.fonts.bold, fontSize: 12 }}>{t("order.expandDetails")}</UIText>
            <Ionicons name="chevron-up" size={15} color={brandColor} />
          </Pressable>
        )}

        {expanded && (
          <ScrollView style={styles.expandedScroll} showsVerticalScrollIndicator={false}>
            <UIText style={[styles.timelineHeader, { color: theme.colors.text.primary, textAlign: TEXT_START }]}>{t("order.timeline")}</UIText>
            {phase === "cancelled" || phase === "archived" ? (
              <View style={[styles.cancelledRow, { flexDirection: flexRow(IS_RTL) }]}><Ionicons name="close-circle" size={22} color={theme.colors.status.error} /><UIText style={[styles.stepLabel, { color: theme.colors.status.error }]}>{statusView.label}</UIText></View>
            ) : STATUS_STEPS.map((step, idx) => (
              <TimelineStep key={step.status} step={step} isCompleted={idx < currentStepIndex || (terminal && idx === currentStepIndex)} isCurrent={!terminal && idx === currentStepIndex} isLast={idx === STATUS_STEPS.length - 1} />
            ))}
            <Pressable onPress={() => router.push(`/(customer)/(account)/order/${id}` as import("expo-router").Href)} style={[styles.detailsLink, { borderColor: theme.colors.border.default, flexDirection: flexRow(IS_RTL) }]} accessibilityRole="button">
              <UIText style={{ color: brandColor, fontFamily: legacyTheme.fonts.bold }}>{t("order.viewOrderDetails")}</UIText>
              <Ionicons name={FORWARD_CHEVRON} size={17} color={brandColor} />
            </Pressable>
          </ScrollView>
        )}
      </View>
    </View>
  );
}

function getStyles(theme: NativeTheme) {
  return StyleSheet.create({
  screen: { flex: 1 },
  headerGradient: {
    zIndex: 10,
  },
  header: {
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    zIndex: 2,
  },
  backBtn: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 17,
  },
  orderNumber: { fontFamily: legacyTheme.fonts.medium, fontSize: 12, marginTop: 2, textAlign: "center", writingDirection: "ltr" },
  mapArea: { flex: 1, minHeight: 220, overflow: "hidden" },
  mapEmpty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  emptyText: { fontFamily: legacyTheme.fonts.medium, fontSize: 13, textAlign: "center" },
  locationChip: {
    position: "absolute", top: 16, start: 16, end: 16,
    alignItems: "center", gap: 9, paddingHorizontal: 14, paddingVertical: 11,
    borderRadius: 14, ...theme.shadows[1],
  },
  liveDot: { height: 8, width: 8, borderRadius: 4 },
  locationText: { flex: 1, fontFamily: legacyTheme.fonts.medium, fontSize: 13, textAlign: TEXT_START },
  bottomSheet: {
    borderTopLeftRadius: 26, borderTopRightRadius: 26,
    borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20,
    marginTop: -12, zIndex: 2, ...theme.shadows[1],
  },
  sheetHandlePress: { paddingTop: 8 },
  sheetHandle: { width: 36, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 13 },
  sheetHeading: { alignItems: "center", justifyContent: "space-between" },
  sheetEyebrow: { fontFamily: legacyTheme.fonts.medium, fontSize: 12, marginBottom: 3 },
  sheetStatus: { fontFamily: legacyTheme.fonts.bold, fontSize: 21 },
  stageBadge: { width: 42, height: 42, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  progressRail: { gap: 4, marginTop: 16 },
  progressSegment: { flex: 1, height: 5, borderRadius: 3 },
  sheetMeta: { alignItems: "center", gap: 7, marginTop: 14 },
  sheetMetaText: { flex: 1, fontFamily: legacyTheme.fonts.medium, fontSize: 12, textAlign: TEXT_START },
  driverStrip: {
    alignItems: "center", borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16, padding: 10, marginTop: 15,
  },
  expandRow: { alignSelf: "center", alignItems: "center", gap: 5, marginTop: 14, paddingVertical: 3 },
  expandedScroll: { flex: 1, marginTop: 18 },
  cancelledRow: { alignItems: "center", gap: 10, paddingVertical: 16 },
  detailsLink: { alignItems: "center", justifyContent: "space-between", borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 18 },
  content: {
    paddingHorizontal: 20,
    paddingTop: 24,
  },
  skelBlock: {
    borderRadius: 16,
    marginBottom: 24,
  },
  metaCard: {
    padding: 20,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 24,
  },
  metaRow: {
    justifyContent: "space-between",
    alignItems: "center",
  },
  metaLabel: {
    fontFamily: legacyTheme.fonts.medium,
    fontSize: 12,
    marginBottom: 4,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  metaValue: {
    fontFamily: legacyTheme.fonts.extrabold,
    fontSize: 18,
  },
  metaValueSm: {
    fontFamily: legacyTheme.fonts.extrabold,
    fontSize: 13,
  },
  mapCard: {
    height: Math.min(520, Math.max(340, Dimensions.get("window").height * 0.52)),
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 24,
    overflow: "hidden",
  },
  destPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#fff",
  },
  driverPin: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#fff",
  },
  mapBtn: {
    position: "absolute",
    bottom: 27,
    end: 16,
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    justifyContent: "center",
    width: 44,
    height: 44,
    borderRadius: 16,
    ...theme.shadows[1],
  },
  mapBtnText: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 13,
  },
  driverCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 24,
    ...theme.shadows[1],
  },
  driverHeader: {
    alignItems: "center",
  },
  driverAvatar: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  driverName: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 15,
  },
  driverStatus: {
    fontFamily: legacyTheme.fonts.medium,
    fontSize: 13,
    marginTop: 2,
  },
  callBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  timelineCard: {
    padding: 24,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  timelineHeader: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 16,
    marginBottom: 24,
  },
  timelineList: {
    paddingLeft: 8,
  },
  stepContainer: {
    alignItems: "flex-start",
  },
  stepIndicator: {
    alignItems: "center",
    width: 32,
  },
  stepDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  stepLine: {
    width: 2,
    height: 40,
    marginVertical: -4,
    zIndex: 1,
  },
  stepContent: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 6,
    minHeight: 64,
  },
  stepLabel: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 15,
  },
  stepSublabel: {
    fontFamily: legacyTheme.fonts.medium,
    fontSize: 13,
    marginTop: 4,
  },
  errorRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  errorBack: {
    position: "absolute",
    top: 12,
    start: 16,
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  errorIconWell: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  errorTitle: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 18,
    marginBottom: 8,
    textAlign: "center",
  },
  errorBody: {
    fontFamily: legacyTheme.fonts.medium,
    fontSize: 14,
    textAlign: "center",
    marginBottom: 24,
  },
  errorRetry: {
    flexDirection: flexRow(IS_RTL),
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 24,
  },
  errorRetryText: {
    fontFamily: legacyTheme.fonts.bold,
    fontSize: 14,
    color: "#fff",
  },
  });
}
