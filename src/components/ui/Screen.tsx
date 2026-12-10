// src/components/ui/Screen.tsx

import { COLORS, SPACING, TAB_BAR_HEIGHT, TYPE } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';

interface ScreenProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  progress?: number;
  right?: ReactNode;
  footer?: ReactNode;
  tabs?: ReactNode;
  noScroll?: boolean;
}

export function Screen({
  children,
  title,
  subtitle,
  onBack,
  progress,
  right,
  footer,
  tabs,
  noScroll,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const { isTablet, isWideTablet, horizontalPadding: pad, contentMaxWidth: maxW } = useResponsiveLayout();

  const contentStyle = {
    paddingHorizontal: pad,
    paddingTop: isTablet ? SPACING.s4 : SPACING.s3,
    paddingBottom: tabs
      ? TAB_BAR_HEIGHT + SPACING.s4 + insets.bottom
      : footer ? SPACING.s4 : isTablet ? SPACING.s6 : SPACING.s5,
    maxWidth: maxW,
    width: '100%' as const,
    alignSelf: 'center' as const,
  };

  const showNav = !!(onBack || progress != null || right);

  return (
    <AppErrorBoundary>
      <SafeAreaView
        style={styles.safe}
        edges={tabs ? ['top', 'left', 'right'] : ['top', 'left', 'right', 'bottom']}
      >
        <View style={styles.root}>
        {showNav && (
          <View
            style={[
              styles.nav,
              {
                maxWidth: maxW,
                alignSelf: 'center',
                width: '100%',
                minHeight: isTablet ? 60 : 52,
                paddingHorizontal: isTablet ? 20 : 12,
              },
            ]}
          >
            {onBack ? (
              <Pressable
                style={styles.iconBtn}
                onPress={onBack}
                hitSlop={8}
                testID="screen-back"
                accessibilityRole="button"
                accessibilityLabel="Go back"
              >
                <Ionicons name="chevron-back" size={22} color={COLORS.t1} />
              </Pressable>
            ) : (
              <View style={{ width: 44 }} />
            )}
            {progress != null ? (
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
              </View>
            ) : (
              <View style={{ flex: 1 }} />
            )}
            {right ?? <View style={{ width: 44 }} />}
          </View>
        )}

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={contentStyle}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEnabled={!noScroll}
        >
          {title && (
            <View style={[styles.titleBlock, isTablet && styles.titleBlockTablet]}>
              <Text style={[styles.h1, isTablet && styles.h1Tablet, isWideTablet && styles.h1WideTablet]}>
                {title}
              </Text>
              {subtitle && <Text style={styles.sub}>{subtitle}</Text>}
            </View>
          )}
          {children}
        </ScrollView>

        {footer && (
          <View style={[styles.footer, { paddingHorizontal: pad }]}>
            <View style={{ maxWidth: maxW, alignSelf: 'center', width: '100%', gap: 12 }}>
              {footer}
            </View>
          </View>
        )}

        {tabs}
        </View>
      </SafeAreaView>
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  root: { flex: 1, backgroundColor: COLORS.bg },
  nav: {
    minHeight: 52,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.s2,
    paddingHorizontal: 12,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    flex: 1,
    height: 6, // Slightly thicker for premium look
    borderRadius: 6,
    backgroundColor: COLORS.soft, // Matches the screenshot's light gray track
    overflow: 'hidden',
    marginHorizontal: SPACING.s2,
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.accent,
    borderRadius: 6,
  },
  titleBlock: { marginBottom: SPACING.s5 },
  h1: { ...TYPE.h1, color: COLORS.t1 },
  titleBlockTablet: { marginBottom: SPACING.s6 },
  h1Tablet: { fontSize: 36, lineHeight: 44 },
  h1WideTablet: { fontSize: 40, lineHeight: 48 },
  sub: { ...TYPE.sub, marginTop: SPACING.s2 },
  footer: {
    paddingTop: SPACING.s3,
    paddingBottom: SPACING.s3 + 100,
    backgroundColor: COLORS.bg,
  },
});