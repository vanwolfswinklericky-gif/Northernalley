// src/app/(auth)/_layout.tsx

import { COLORS } from '@/constants/theme';
import { Stack } from 'expo-router';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';

export default function AuthLayout() {
  return (
    <AppErrorBoundary>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: COLORS.bg },
          animation: 'slide_from_right',
        }}
      />
    </AppErrorBoundary>
  );
}