// src/screens/auth/OnboardingScreen.tsx

import { Button } from '@/components/ui/Button';
import { Container } from '@/components/ui/Container';
import { LineChart, makeSeries } from '@/components/ui/LineChart';
import { COLORS } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { Image, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

interface OnboardingScreenProps {
  onStart: () => void;
  onSignIn: () => void;
}

export function OnboardingScreen({ onStart, onSignIn }: OnboardingScreenProps) {
  const { width, height, isTablet, isWideTablet, horizontalPadding, contentMaxWidth } = useResponsiveLayout();
  const isLandscape = width > height;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <View
        style={[
          styles.content,
          {
            maxWidth: contentMaxWidth,
            paddingHorizontal: horizontalPadding,
            paddingTop: isLandscape ? 16 : isTablet ? 32 : 24,
          },
        ]}
      >
        <View style={styles.brand}>
          <Image
            source={require('../../assets/images/splash-logo.png')}
            style={styles.brandLogo}
            resizeMode="contain"
          />
          <Text style={styles.brandName}>NorthernAlley</Text>
        </View>

        <View
          style={[
            styles.hero,
            isTablet && styles.heroTablet,
            isWideTablet && isLandscape && styles.heroLandscape,
          ]}
        >
          <View style={[styles.previewColumn, isWideTablet && isLandscape && styles.previewColumnLandscape]}>
            <Container style={[styles.previewCard, isTablet && styles.previewCardTablet]}>
              <View style={styles.previewTop}>
                <Text style={styles.previewLabel}>Your next buy</Text>
                <View style={styles.chip}>
                  <Text style={styles.chipText}>Nov 1</Text>
                </View>
              </View>
              <Text style={styles.previewAmount}>$100.00</Text>
              <LineChart data={makeSeries(7, 40, 0.006, 0.05)} height={70} />
              <Text style={styles.previewDisclaimer}>Illustrative only — not historical performance</Text>
            </Container>
          </View>

          <View
            style={[
              styles.copyColumn,
              isTablet && styles.copyColumnTablet,
              isWideTablet && isLandscape && styles.copyColumnLandscape,
            ]}
          >
            <Text
              style={[
                styles.headline,
                isTablet && styles.headlineTablet,
                isWideTablet && isLandscape && styles.headlineLandscape,
              ]}
            >
              Build a crypto portfolio, one month at a time.
            </Text>
            <Text
              style={[
                styles.subline,
                isTablet && styles.sublineTablet,
                isWideTablet && isLandscape && styles.sublineLandscape,
              ]}
            >
              Pick a basket, set an amount, and we&apos;ll invest for you automatically.
            </Text>
          </View>
        </View>
      </View>

      <View
        style={[
          styles.footer,
          {
            maxWidth: isTablet ? 560 : undefined,
            alignSelf: 'center',
            width: '100%',
            paddingHorizontal: horizontalPadding,
            paddingBottom: isTablet ? (isLandscape ? 24 : 48) : 116,
          },
        ]}
      >
        <Button label="Get Started" variant="accent" onPress={onStart} />
        <Button label="I already have an account" variant="ghost" onPress={onSignIn} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandLogo: {
    width: 28,
    height: 28,
  },
  brandName: {
    fontWeight: '600',
    fontSize: 17,
    letterSpacing: -0.34,
    color: COLORS.t1,
  },
  hero: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 48,
  },
  heroTablet: {
    alignItems: 'center',
    gap: 24,
    paddingVertical: 32,
  },
  heroLandscape: {
    flexDirection: 'row',
    gap: 32,
  },
  previewColumn: {
    width: '100%',
  },
  previewColumnLandscape: {
    width: '44%',
  },
  previewCard: {
    marginBottom: 40,
    maxWidth: 360,
  },
  previewCardTablet: {
    width: '100%',
    maxWidth: 400,
    marginBottom: 0,
    alignSelf: 'center',
  },
  copyColumn: {
    width: '100%',
  },
  copyColumnTablet: {
    maxWidth: 540,
    alignItems: 'center',
  },
  copyColumnLandscape: {
    maxWidth: 480,
    alignItems: 'flex-start',
    width: '50%',
  },
  previewTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  previewLabel: {
    fontSize: 13,
    color: COLORS.t2,
    fontWeight: '500',
  },
  chip: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: COLORS.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.t2,
  },
  previewAmount: {
    fontSize: 28,
    fontWeight: '600',
    letterSpacing: -0.84,
    color: COLORS.t1,
  },
  previewDisclaimer: {
    color: COLORS.t2,
    fontSize: 10,
    marginTop: 6,
    textAlign: 'right',
  },
  headline: {
    fontSize: 44,
    lineHeight: 46,
    fontWeight: '600',
    letterSpacing: -1.4,
    maxWidth: 420,
    color: COLORS.t1,
  },
  headlineTablet: {
    fontSize: 48,
    lineHeight: 54,
    textAlign: 'center',
  },
  headlineLandscape: { textAlign: 'left' },
  subline: {
    fontSize: 17,
    color: COLORS.t2,
    marginTop: 16,
    maxWidth: 380,
    lineHeight: 24,
  },
  sublineTablet: { textAlign: 'center' },
  sublineLandscape: { textAlign: 'left' },
  footer: {
    gap: 8,
  },
});