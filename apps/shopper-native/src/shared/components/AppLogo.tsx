/**
 * AppLogo — reusable white-label brand-mark renderer.
 *
 * Reads the active merchant's configured `logoUrl` and `brandName`.
 * Falls back gracefully to the bundled brand mark, and if unavailable,
 * to a clean themed store emblem.
 */

import React, { useState } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@pharmacy/ui-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import { useMerchantConfig } from "@/config/merchantConfig";
import { safeUri } from "@/utils/format";

import brandMark from "../../../assets/brand-mark.png";

const SIZE: Record<"xs" | "sm" | "md" | "lg" | "xl", number> = {
  xs: 24,
  sm: 40,
  md: 64,
  lg: 96,
  xl: 140,
};

const ICON_SIZE: Record<keyof typeof SIZE, number> = {
  xs: 13,
  sm: 22,
  md: 35,
  lg: 52,
  xl: 76,
};

const GLYPH_INSET = 0.82;
const RADIUS_RATIO = 0.24;

export type AppLogoSize = keyof typeof SIZE;

export interface AppLogoProps {
  size?: AppLogoSize | number;
  style?: StyleProp<ViewStyle>;
}

export function AppLogo({ size = "md", style }: AppLogoProps): React.ReactElement {
  const { theme } = useTheme();
  const { brandName, logoUrl } = useMerchantConfig();
  const px = typeof size === "number" ? size : SIZE[size];
  const icon = typeof size === "number" ? Math.round(size * 0.55) : ICON_SIZE[size];
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [localFailed, setLocalFailed] = useState(false);
  const reduced = useReducedMotion();

  const remoteLogoUri = safeUri(logoUrl);
  const useRemote = Boolean(remoteLogoUri && !remoteFailed);

  const enterAnimation = reduced
    ? undefined
    : FadeIn.springify().damping(14).mass(0.8).duration(450);

  return (
    <Animated.View
      entering={enterAnimation}
      style={[
        s.container,
        {
          width: px,
          height: px,
          borderRadius: Math.round(px * RADIUS_RATIO),
          backgroundColor: theme.colors.canvas.surface,
          borderColor: theme.colors.border.subtle,
        },
        style,
      ]}
      accessibilityRole="image"
      accessibilityLabel={brandName}
    >
      {useRemote ? (
        <Image
          source={{ uri: remoteLogoUri! }}
          style={{
            width: px * GLYPH_INSET,
            height: px * GLYPH_INSET,
          }}
          contentFit="contain"
          onError={() => setRemoteFailed(true)}
          accessibilityLabel={brandName}
          accessibilityIgnoresInvertColors
        />
      ) : localFailed ? (
        <Ionicons
          name="medkit"
          size={icon}
          color={theme.colors.brand.primary}
        />
      ) : (
        <Image
          source={brandMark}
          style={{
            width: px * GLYPH_INSET,
            height: px * GLYPH_INSET,
          }}
          contentFit="contain"
          onError={() => setLocalFailed(true)}
          accessibilityLabel={brandName}
          accessibilityIgnoresInvertColors
        />
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  container: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
});
