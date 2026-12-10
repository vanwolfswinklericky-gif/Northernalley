import { useWindowDimensions } from 'react-native';

const TABLET_WIDTH = 600;
const WIDE_TABLET_WIDTH = 900;

export function useResponsiveLayout() {
  const { width, height } = useWindowDimensions();
  const isTablet = width >= TABLET_WIDTH;
  const isWideTablet = width >= WIDE_TABLET_WIDTH;

  return {
    width,
    height,
    isTablet,
    isWideTablet,
    horizontalPadding: isWideTablet ? 40 : isTablet ? 32 : 24,
    contentMaxWidth: isWideTablet ? 1040 : isTablet ? 720 : undefined,
  };
}
