import { Button } from '@/components/ui/Button';
import { Screen } from '@/components/ui/Screen';
import { TextInput } from '@/components/ui/TextInput';
import { useLoginWithEmail } from '@privy-io/expo';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';
import { apiRequest } from '@/lib/api';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';
import { COLORS } from '@/constants/theme';
import { z } from 'zod';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';
const reviewerResponseSchema = z.object({
  token: z.string().min(1),
  userId: z.string().min(1),
  expiresAt: z.number(),
});

export default function Login() {
  const router = useRouter();
  const { sendCode, loginWithCode } = useLoginWithEmail();
  const setReviewerSession = useReviewerAuthStore((state) => state.setSession);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [reviewerPassword, setReviewerPassword] = useState('');
  const [reviewerMode, setReviewerMode] = useState(false);
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [loading, setLoading] = useState(false);

  const handleSend = async () => {
    setLoading(true);
    try {
      await sendCode({ email });
      setStep('code');
    } catch (err: any) {
      Alert.alert('Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    setLoading(true);
    try {
      await loginWithCode({ code, email });
      // Do not navigate manually! RootNavigator will automatically redirect.
    } catch (err: any) {
      Alert.alert('Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReviewerSignIn = async () => {
    setLoading(true);
    try {
      const response = await apiRequest(`${API_URL}/api/reviewer-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: reviewerPassword }),
      });
      const payload: unknown = await response.json();
      const parsed = reviewerResponseSchema.safeParse(payload);
      if (!response.ok || !parsed.success) {
        const errorMessage =
          typeof payload === 'object' &&
          payload !== null &&
          'error' in payload &&
          typeof payload.error === 'string'
            ? payload.error
            : 'Reviewer sign-in failed.';
        throw new Error(errorMessage);
      }

      setReviewerSession(parsed.data);
      setReviewerPassword('');
      router.replace('/(app)/(tabs)/dashboard');
    } catch (error) {
      Alert.alert(
        'Reviewer sign-in failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen title={reviewerMode ? 'App Review Sign In' : 'Sign In'} subtitle={
      reviewerMode
        ? 'Use the restricted reviewer credentials supplied for this app.'
        : 'Enter your email to continue.'
    }>
      {!reviewerMode && (step === 'email' ? (
        <>
          <TextInput
            label="Email"
            value={email}
            onChange={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            testID="privy-login-email"
          />
          <Button label="Send Code" onPress={handleSend} loading={loading} />
        </>
      ) : (
        <>
          <TextInput
            label="Verification code"
            value={code}
            onChange={setCode}
            keyboardType="number-pad"
            testID="privy-login-code"
          />
          <Button label="Verify" onPress={handleVerify} loading={loading} />
        </>
      ))}
      {reviewerMode && (
        <>
          <TextInput
            label="Reviewer email"
            value={email}
            onChange={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            testID="reviewer-email"
          />
          <TextInput
            label="Reviewer password"
            value={reviewerPassword}
            onChange={setReviewerPassword}
            secureTextEntry
            autoCapitalize="none"
            testID="reviewer-password"
          />
          <Text style={{ color: COLORS.t2, fontSize: 14, lineHeight: 20 }}>
            Reviewer access is read-only and expires automatically.
          </Text>
          <Button
            label="Continue as reviewer"
            onPress={handleReviewerSignIn}
            loading={loading}
            disabled={!email || !reviewerPassword}
            testID="reviewer-sign-in"
          />
        </>
      )}
      <Button
        label={reviewerMode ? 'Use regular sign in' : 'App Review sign in'}
        variant="ghost"
        onPress={() => setReviewerMode((enabled) => !enabled)}
        disabled={loading}
        testID="toggle-reviewer-sign-in"
      />
    </Screen>
  );
}