/**
 * Active Order Banner Component
 * 
 * A persistent banner that appears at the top of the screen when there's an active order.
 * Displays persisted order stage and an action to open the tracker.
 * Tapping the banner navigates to the order tracking screen.
 */

import React, { useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { router } from 'expo-router';
import Animated, {
  useAnimatedStyle,
  withSpring,
  withTiming,
  useSharedValue,
  withSequence,
  withDelay,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useOrderStore } from '@/stores/orders';
import { mapOrderStatus, type OrderTone } from '@/features/orders/lib/statusMap';
import { TRACKING_PHASES, trackingPhaseForStatus } from '@/features/orders/lib/trackingState';
import { flexRow, isRtl, textAlignStart } from '@/utils/layout';

/** Hex values for the semantic tones mapOrderStatus returns — this banner's
 *  own presentation layer, not a second status model. */
const TONE_COLORS: Record<OrderTone, { color: string; bgColor: string }> = {
  neutral: { color: '#6B7280', bgColor: '#F3F4F6' },
  info:    { color: '#3B82F6', bgColor: '#DBEAFE' },
  brand:   { color: '#086F63', bgColor: '#E1F5F2' },
  success: { color: '#10B981', bgColor: '#D1FAE5' },
  warning: { color: '#F59E0B', bgColor: '#FEF3C7' },
  error:   { color: '#EF4444', bgColor: '#FEE2E2' },
};

interface ActiveOrderBannerProps {
  /** Optional custom styles */
  style?: any;
}

export const ActiveOrderBanner: React.FC<ActiveOrderBannerProps> = ({ style }) => {
  const { activeOrder, isTracking } = useOrderStore();
  const { t } = useTranslation();
  
  // Animation values
  const translateY = useSharedValue(-100);
  const opacity = useSharedValue(0);
  const pulse = useSharedValue(1);

  // Animated styles
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));


  // Show/hide banner based on active order
  useEffect(() => {
    if (activeOrder && isTracking) {
      // Slide in with spring animation
      translateY.value = withSpring(0, {
        damping: 15,
        stiffness: 100,
        mass: 1,
      });
      opacity.value = withTiming(1, { duration: 300 });

      // Start pulse animation for the indicator
      pulse.value = withSequence(
        withDelay(1000, withSpring(1.3)),
        withSpring(1)
      );

    } else {
      // Slide out with different spring
      translateY.value = withSpring(-120, {
        damping: 20,
        stiffness: 150,
        mass: 0.8,
      });
      opacity.value = withTiming(0, { duration: 250 });
      
    }
  }, [activeOrder, isTracking]);

  // Handle banner press - navigate to tracking screen
  const handlePress = () => {
    if (activeOrder) {
      // 🆕 Press animation
      translateY.value = withSequence(
        withSpring(10, { damping: 10, stiffness: 200 }),
        withSpring(0, { damping: 15, stiffness: 100 })
      );
      
      router.push(`/(customer)/order-tracking/${activeOrder.id}` as import('expo-router').Href);
    }
  };

  // Don't render anything if no active order
  if (!activeOrder || !isTracking) {
    return null;
  }

  // Real status label/tone/icon — shared with the tracking screen and the
  // orders list, not a third independent copy of the status→display map.
  const statusView = mapOrderStatus(activeOrder.status, t);
  const statusInfo = { text: statusView.label, icon: statusView.icon, ...TONE_COLORS[statusView.tone] };

  const phase = trackingPhaseForStatus(activeOrder.status);
  const phaseIndex = TRACKING_PHASES.findIndex(item => item === phase);
  const shouldShowDriver = phase === 'assigned' || phase === 'on_the_way';
  const driverName = activeOrder.driverName?.trim();
  const publicDriverName = driverName && !/\[(?:QA|TEST)\]|^(?:qa|test)(?:\b|[._-])/i.test(driverName) ? driverName : null;
  const secondaryText = shouldShowDriver
    ? publicDriverName ?? (phase === 'on_the_way' ? t('order.driverOnWayToYou') : t('order.driverAssigned'))
    : t('order.deliveryJourney');

  return (
    <Animated.View style={[styles.container, animatedStyle, style]}>
      <View style={styles.glowContainer}>
        <TouchableOpacity 
          activeOpacity={0.9}
          accessibilityRole="button"
          style={styles.touchable}
          onPress={handlePress}
        >
          <View style={[styles.content, { flexDirection: flexRow(isRtl()) }]}>
            {/* Left side - Status indicator with pulse */}
            <View style={[styles.leftSection, { flexDirection: flexRow(isRtl()) }]}>
              <Animated.View style={[styles.indicator, pulseStyle]}>
                <View style={[styles.indicatorDot, { backgroundColor: statusInfo.color }]} />
              </Animated.View>
              
              <View style={styles.statusContainer}>
                <View style={styles.statusRow}>
                  <Text style={[styles.statusText, { textAlign: textAlignStart(isRtl()) }]}>
                    {statusInfo.text}
                  </Text>
                </View>
                <Text style={[styles.driverText, { textAlign: textAlignStart(isRtl()) }]} numberOfLines={1}>
                  {secondaryText}
                </Text>
              </View>
            </View>

          {/* Tracking action; no synthetic ETA is displayed. */}
          <View style={[styles.rightSection, { flexDirection: flexRow(isRtl()) }]}>
              <View style={[styles.etaContainer, { backgroundColor: statusInfo.bgColor || '#F3F4F6' }]}>
                <Ionicons name="navigate-outline" size={16} color={statusInfo.color} />
                <Text style={[styles.etaText, { color: statusInfo.color }]}>
                  {t('tracking.trackDriverBtn')}
                </Text>
              </View>
              
              <Ionicons 
                name={isRtl() ? 'chevron-back-outline' : 'chevron-forward-outline'}
                size={20} 
                color="#9CA3AF" 
                style={styles.arrowIcon}
              />
            </View>
          </View>
          <View style={[styles.progressRail, { flexDirection: flexRow(isRtl()) }]}>
            {TRACKING_PHASES.map((step, index) => (
              <View key={step} style={[styles.progressSegment, { backgroundColor: phaseIndex >= index ? statusInfo.color : '#DFE8E8' }]} />
            ))}
          </View>

        </TouchableOpacity>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    paddingHorizontal: 16,
    paddingTop: 8,
    elevation: 10,
  },
  glowContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    shadowColor: '#086F63',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    overflow: 'hidden',
  },
  touchable: {
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  leftSection: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 12,
  },
  indicator: {
    marginRight: 12,
    width: 16,
    height: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  indicatorDot: {
    width: 10,
    height: 10,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.8)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  statusContainer: {
    flex: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 2,
  },
  driverText: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '500',
  },
  rightSection: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  etaContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    marginRight: 8,
    backgroundColor: '#F3F4F6',
  },
  etaText: {
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 4,
    color: '#4B5563',
  },
  arrowIcon: {
    marginLeft: 4,
  },
  progressRail: {
    gap: 4,
    marginTop: 11,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
});

export default ActiveOrderBanner;
