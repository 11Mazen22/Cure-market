import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { notifySplashExited } from "@/shared/splashBridge";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const VIDEO_MODULE = require("../../../assets/splash-video.mp4");
const VIDEO_URI: string =
  typeof VIDEO_MODULE === "string"
    ? VIDEO_MODULE
    : VIDEO_MODULE?.uri ?? VIDEO_MODULE?.default;

const LOAD_TIMEOUT_MS = 2_500;
const EXIT_FADE_MS = 280;
let alreadyShown = false;

export function LaunchSplashOverlay(): React.ReactElement | null {
  const reducedMotion = useReducedMotion() ?? false;
  const [visible, setVisible] = useState(!alreadyShown);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const finishedRef = useRef(false);
  const overlayOpacity = useSharedValue(1);

  const finish = useCallback((duration = EXIT_FADE_MS) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    overlayOpacity.value = withTiming(0, {
      duration,
      easing: Easing.out(Easing.cubic),
    });
    setTimeout(() => {
      notifySplashExited();
      setVisible(false);
    }, duration + 60);
  }, [overlayOpacity]);

  useEffect(() => {
    if (!visible) {
      notifySplashExited();
      return;
    }
    alreadyShown = true;

    if (reducedMotion || !VIDEO_URI) {
      finish(120);
      return;
    }

    const timeout = setTimeout(() => finish(180), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [finish, reducedMotion, visible]);

  const handleCanPlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || finishedRef.current) return;
    video.currentTime = 0;
    void video.play().catch(() => finish(180));
  }, [finish]);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlayOpacity.value }));
  if (!visible) return null;

  return (
    <Animated.View style={[styles.root, overlayStyle]} accessibilityViewIsModal>
      {React.createElement("video", {
        ref: videoRef,
        src: VIDEO_URI,
        muted: true,
        autoPlay: true,
        playsInline: true,
        preload: "auto",
        onCanPlay: handleCanPlay,
        onEnded: () => finish(),
        onError: () => finish(180),
        style: {
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
        },
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    // Web must position against the viewport; provider siblings are not
    // guaranteed to share the same flex stacking context.
    position: "fixed" as "absolute",
    zIndex: 9999,
    backgroundColor: "#FFFFFF",
  },
});
