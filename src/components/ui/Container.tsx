// src/components/ui/Container.tsx

import { COLORS, RADIUS, SHADOW } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

interface ContainerProps {
  children: ReactNode;
  onPress?: () => void;
  selected?: boolean;
  flush?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Container({
  children,
  onPress,
  selected,
  flush,
  style,
  testID,
}: ContainerProps) {
  const { isWideTablet } = useResponsiveLayout();
  const inner = (
    <View
      style={[
        styles.card,
        isWideTablet && styles.wideTabletCard,
        flush && styles.flush,
        selected && styles.selected,
        style,
      ]}
    >
      {children}
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        testID={testID ?? 'container-action'}
        accessibilityRole="button"
        style={({ pressed }) => [pressed && { transform: [{ scale: 0.99 }] }]}
      >
        {inner}
      </Pressable>
    );
  }
  return inner;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: 24,
    borderWidth: 2,
    borderColor: 'transparent',
    ...SHADOW,
  },
  flush: {
    paddingHorizontal: 0,
    paddingVertical: 8,
  },
  wideTabletCard: { padding: 28 },
  selected: {
    borderColor: COLORS.accent,   // ← was COLORS.t1
  },
});