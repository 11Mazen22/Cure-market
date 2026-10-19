import React, { memo, useCallback, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { CustomerUI, useTheme } from "@pharmacy/ui-native";
import { flexRow, isRtl, textAlignStart } from "@/utils/layout";
import { useScreenLayout } from "@/utils/responsive";
import { useUnreadCount } from "@/features/notifications";
import { useAuth } from "@/features/auth";
import { usePremiumCheckout } from "@/features/checkout/hooks/usePremiumCheckout";
import { useDeliveryQuote } from "@/features/delivery/useDeliveryQuote";
import { AddressFormDrawer } from "@/features/addresses/components/AddressFormDrawer";
import { useAddressStore, type AddressFormData } from "@/features/addresses/store";
import { ADDRESS_LABELS } from "@/features/addresses/types";
import { showErrorSheet } from "@/shared/store/appSheetStore";
import { PressableScale } from "@/shared/motion";
import { AppLogo } from "@/shared/components/AppLogo";
import { useMerchantConfig } from "@/config/merchantConfig";

const IS_RTL = isRtl();

export const DeliveryHeader = memo(function DeliveryHeader() {
  const { t } = useTranslation();
  const { isTablet, pagePad } = useScreenLayout();
  const { theme } = useTheme();
  const { brandName, features } = useMerchantConfig();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const { user: authUser } = useAuth();
  const unreadCount = useUnreadCount(authUser?.id);
  const notifBadge = typeof unreadCount === "number" ? unreadCount : 0;

  const { selectedAddress, pricing } = usePremiumCheckout();
  const quote = useDeliveryQuote({
    subtotal: pricing.subtotal,
    customerCoords:
      selectedAddress?.lat && selectedAddress?.lng
        ? { lat: selectedAddress.lat, lng: selectedAddress.lng }
        : null,
    address: selectedAddress
      ? { city: selectedAddress.city, streetName: selectedAddress.street }
      : undefined,
  });

  const [isAddressDrawerOpen, setIsAddressDrawerOpen] = useState(false);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const addAddress = useAddressStore((s) => s.add);

  const openAddressDrawer = useCallback(() => {
    if (!authUser?.id) {
      router.push({ pathname: "/(auth)/login", params: { redirect: "/(customer)/(tabs)" } });
      return;
    }
    setIsAddressDrawerOpen(true);
  }, [authUser?.id, router]);

  const goAssistant = useCallback(() => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    router.push("/(customer)/assistant");
  }, [router]);

  const handleAddressSubmit = useCallback(
    async (form: AddressFormData) => {
      if (!authUser?.id) return;
      setIsSavingAddress(true);
      try {
        await addAddress(authUser.id, form);
        setIsAddressDrawerOpen(false);
      } catch (e) {
        showErrorSheet(
          t("addresses.saveError"),
          e instanceof Error ? e.message : t("addresses.saveErrorDesc"),
        );
      } finally {
        setIsSavingAddress(false);
      }
    },
    [authUser?.id, addAddress, t],
  );

  const addressLabelConfig = selectedAddress
    ? ADDRESS_LABELS.find((l) => l.key === selectedAddress.label)
    : undefined;

  const pinTone = quote.isDeliverable ? theme.colors.brand.primary : theme.colors.status.error;
  const pinTint = quote.isDeliverable
    ? theme.colors.brand.primaryLight
    : theme.colors.status.errorBg;

  return (
    <>
      <View
        style={[
          s.header,
          {
            paddingTop: Math.max(insets.top, isTablet ? 14 : 10) + 4,
            paddingHorizontal: pagePad,
            backgroundColor: theme.colors.canvas.surface,
            borderBottomColor: theme.colors.border.subtle,
            flexDirection: flexRow(IS_RTL),
          },
        ]}
      >
        <View style={[s.brandAndLocation, { flexDirection: flexRow(IS_RTL) }]}>
          <AppLogo size="sm" style={s.logoTile} />

          <View style={s.locationBox}>
            <PressableScale
              style={[s.locationBoxInner, { flexDirection: flexRow(IS_RTL) }]}
              scaleTo={0.97}
              onPress={openAddressDrawer}
              onPressIn={() => {
                if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
              }}
              accessibilityRole="button"
              accessibilityLabel={t("home.deliverTo", "Delivering to")}
            >
              <View style={s.textBlock}>
                <View style={[s.eyebrowRow, { flexDirection: flexRow(IS_RTL) }]}>
                  <CustomerUI.Typography
                    variant="caption"
                    weight="bold"
                    color={theme.colors.brand.primary}
                    numberOfLines={1}
                  >
                    {brandName}
                  </CustomerUI.Typography>
                  <View
                    style={[
                      s.dotSeparator,
                      { backgroundColor: theme.colors.border.strong },
                    ]}
                  />
                  <CustomerUI.Typography
                    variant="caption"
                    weight="semibold"
                    color={theme.colors.text.muted}
                  >
                    {t("home.deliverTo", "Delivering to")}
                  </CustomerUI.Typography>
                </View>

                <View style={[s.row, { flexDirection: flexRow(IS_RTL) }]}>
                  <Ionicons
                    name={quote.isDeliverable ? "location" : "location-outline"}
                    size={14}
                    color={pinTone}
                    style={{ marginEnd: 4 }}
                  />
                  <CustomerUI.Typography
                    variant="body"
                    weight="black"
                    color={theme.colors.text.primary}
                    style={{ textAlign: textAlignStart(IS_RTL), flexShrink: 1 }}
                    numberOfLines={1}
                  >
                    {selectedAddress
                      ? addressLabelConfig
                        ? t(addressLabelConfig.labelKey)
                        : selectedAddress.street
                      : t("home.selectLocation", "Select your location")}
                  </CustomerUI.Typography>
                  <View style={[s.chevronPill, { backgroundColor: pinTint }]}>
                    <Ionicons name="chevron-down" size={12} color={pinTone} />
                  </View>
                </View>
              </View>
            </PressableScale>
          </View>
        </View>

        <View style={[s.actions, { flexDirection: flexRow(IS_RTL) }]}>
          {features.enableAiAssistant && (
            <Pressable
              onPress={goAssistant}
              accessibilityRole="button"
              accessibilityLabel={t("assistant.title")}
              style={({ pressed }) => [
                s.actionBtn,
                {
                  backgroundColor: theme.colors.canvas.surfaceMuted,
                  borderColor: theme.colors.border.subtle,
                },
                pressed && { opacity: 0.75, transform: [{ scale: 0.96 }] },
              ]}
            >
              <Ionicons
                name="sparkles-outline"
                size={20}
                color={theme.colors.brand.primary}
              />
            </Pressable>
          )}
          <Pressable
            onPress={() => {
              if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
              router.push("/(customer)/(account)/notifications");
            }}
            accessibilityRole="button"
            accessibilityLabel={t("notifications.title", "Notifications")}
            style={({ pressed }) => [
              s.actionBtn,
              {
                backgroundColor: theme.colors.canvas.surfaceMuted,
                borderColor: theme.colors.border.subtle,
              },
              pressed && { opacity: 0.75, transform: [{ scale: 0.96 }] },
            ]}
          >
            <Ionicons
              name="notifications-outline"
              size={20}
              color={theme.colors.text.primary}
            />
            {notifBadge > 0 && (
              <View
                style={[
                  s.notifBadge,
                  {
                    backgroundColor: theme.colors.status.error,
                    borderColor: theme.colors.canvas.surface,
                  },
                ]}
              >
                <CustomerUI.Typography
                  variant="caption"
                  weight="black"
                  color="#FFF"
                  style={{ fontSize: 9 }}
                >
                  {notifBadge > 9 ? "9+" : notifBadge}
                </CustomerUI.Typography>
              </View>
            )}
          </Pressable>
        </View>
      </View>
      <AddressFormDrawer
        visible={isAddressDrawerOpen}
        onClose={() => setIsAddressDrawerOpen(false)}
        onSubmit={handleAddressSubmit}
        loading={isSavingAddress}
        insetsBottom={insets.bottom}
      />
    </>
  );
});

const s = StyleSheet.create({
  header: {
    paddingBottom: 10,
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandAndLocation: {
    flex: 1,
    alignItems: "center",
    gap: 10,
    marginEnd: 12,
  },
  logoTile: {
    borderRadius: 11,
  },
  locationBox: {
    flex: 1,
  },
  locationBoxInner: {
    alignItems: "center",
  },
  textBlock: {
    flex: 1,
    justifyContent: "center",
    gap: 1,
  },
  eyebrowRow: {
    alignItems: "center",
    gap: 6,
  },
  dotSeparator: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  row: {
    alignItems: "center",
  },
  chevronPill: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    marginStart: 5,
    flexShrink: 0,
  },
  actions: {
    alignItems: "center",
    gap: 8,
  },
  actionBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  notifBadge: {
    position: "absolute",
    top: -2,
    end: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderWidth: 2,
  },
});
