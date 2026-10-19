/**
 * Native launch handoff.
 *
 * The native splash remains visible until the first video frame is decoded
 * and this full-screen view has laid out. The result is one continuous launch
 * instead of native logo -> second logo animation -> video -> another hold.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import * as SplashScreen from "expo-splash-screen";
import { setStatusBarHidden } from "expo-status-bar";
import { useVideoPlayer, VideoView } from "expo-video";

import { notifySplashExited } from "@/shared/splashBridge";

const LOAD_TIMEOUT_MS = 2_500;
const PLAYBACK_WATCHDOG_MS = 4_500;
const EXIT_FADE_MS = 280;
const EXIT_UNMOUNT_MS = 340;

let alreadyShown = false;

export function LaunchSplashOverlay(): React.ReactElement | null {
  const [visible, setVisible] = useState(!alreadyShown);

  useEffect(() => {
    if (visible) {
      alreadyShown = true;
      return;
    }
    notifySplashExited();
  }, [visible]);

  if (!visible) return null;

  return (
    <SplashSequenceView
      onExited={() => {
        notifySplashExited();
        setVisible(false);
      }}
    />
  );
}

function SplashSequenceView({ onExited }: { onExited: () => void }): React.ReactElement {
  const reducedMotion = useReducedMotion() ?? false;
  const overlayOpacity = useSharedValue(1);
  const layoutReadyRef = useRef(false);
  const videoReadyRef = useRef(false);
  const startedRef = useRef(false);
  const exitingRef = useRef(false);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  const player = useVideoPlayer(require("../../../assets/splash-video.mp4"), (instance) => {
    instance.loop = false;
    instance.muted = true;
  });

  const finish = useCallback((duration = EXIT_FADE_MS) => {
    if (exitingRef.current) return;
    exitingRef.current = true;

    if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
    try { player.pause(); } catch { /* player may already be released */ }

    overlayOpacity.value = withTiming(0, {
      duration,
      easing: Easing.out(Easing.cubic),
    });
    unmountTimerRef.current = setTimeout(
      () => onExitedRef.current(),
      duration + (EXIT_UNMOUNT_MS - EXIT_FADE_MS),
    );
  }, [overlayOpacity, player]);

  const start = useCallback(() => {
    if (startedRef.current || !layoutReadyRef.current) return;

    if (reducedMotion) {
      startedRef.current = true;
      void SplashScreen.hideAsync().catch(() => {});
      finish(120);
      return;
    }

    if (!videoReadyRef.current) return;
    startedRef.current = true;

    // Select frame zero while the native splash still covers this view, then
    // start playback and lift the native layer in the same event turn.
    player.currentTime = 0;
    player.play();
    void SplashScreen.hideAsync().catch(() => {});
    watchdogTimerRef.current = setTimeout(() => finish(), PLAYBACK_WATCHDOG_MS);
  }, [finish, player, reducedMotion]);

  const handleLayout = useCallback((_event: LayoutChangeEvent) => {
    layoutReadyRef.current = true;
    start();
  }, [start]);

  useEffect(() => {
    setStatusBarHidden(true, "fade");

    const statusSubscription = player.addListener("statusChange", ({ status }) => {
      if (status === "readyToPlay") {
        videoReadyRef.current = true;
        start();
      } else if (status === "error") {
        void SplashScreen.hideAsync().catch(() => {});
        finish(180);
      }
    });
    const endSubscription = player.addListener("playToEnd", () => finish());

    // Never strand the user behind a native or JS splash if decoding fails.
    const loadTimeout = setTimeout(() => {
      if (startedRef.current) return;
      startedRef.current = true;
      void SplashScreen.hideAsync().catch(() => {});
      finish(180);
    }, LOAD_TIMEOUT_MS);

    return () => {
      statusSubscription.remove();
      endSubscription.remove();
      clearTimeout(loadTimeout);
      if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
      if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
      setStatusBarHidden(false, "fade");
    };
  }, [finish, player, start]);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlayOpacity.value }));

  return (
    <Animated.View
      style={[styles.root, overlayStyle]}
      onLayout={handleLayout}
      accessibilityViewIsModal
      importantForAccessibility="no-hide-descendants"
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFillObject}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    backgroundColor: "#FFFFFF",
  },
});
