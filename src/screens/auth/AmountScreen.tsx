// src/screens/auth/AmountScreen.tsx

import { AmountPill } from '@/components/ui/AmountPill';
import { Button } from '@/components/ui/Button';
import { Screen } from '@/components/ui/Screen';
import { AMOUNTS } from '@/constants/baskets';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { usePlanStore } from '@/store/planStore';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

interface AmountScreenProps {
  onBack: () => void;
  onContinue: () => void;
}

const FREE_PLAN_MAX_AMOUNT = 1000;
const PAID_PLAN_MAX_AMOUNT = 100000;
const MIN_DAILY_AMOUNT = 20;

const fmtEUR = (n: number) => `€${n.toFixed(2)}`;

export function AmountScreen({ onBack, onContinue }: AmountScreenProps) {
  const amount = usePlanStore((s) => s.amount);
  const setAmount = usePlanStore((s) => s.setAmount);
  const frequency = usePlanStore((s) => s.frequency);
  const setFrequency = usePlanStore((s) => s.setFrequency);
  const addOns = usePlanStore((s) => s.addOns);
  const plan = usePlanStore((s) => s.plan);

  const isFree = plan === 'free';
  const isPremium = plan === 'premium';
  const effectiveMax = isFree ? FREE_PLAN_MAX_AMOUNT : PAID_PLAN_MAX_AMOUNT;

  const [isCustom, setIsCustom] = useState(
    () => amount !== null && !AMOUNTS.includes(amount),
  );
  const [customValue, setCustomValue] = useState(
    () => amount !== null && !AMOUNTS.includes(amount) ? String(amount) : '',
  );

  const handleCustomChange = (text: string) => {
    const numericText = text.replace(/[^0-9]/g, '');
    setCustomValue(numericText);

    const num = parseInt(numericText, 10);
    if (!isNaN(num) && num > 0) {
      setAmount(Math.min(num, effectiveMax));
    } else {
      setAmount(0);
    }
  };

  const selectPreset = (presetAmount: number) => {
    setIsCustom(false);
    setCustomValue('');
    setAmount(Math.min(presetAmount, effectiveMax));
  };

  const yearly = (amount ?? 0) * 12;

  // Validation logic
  const isBelowMin = frequency === 'daily' && amount !== null && amount > 0 && amount < MIN_DAILY_AMOUNT;
  const canContinue = amount !== null && amount > 0 && !isBelowMin;

  return (
    <Screen
      onBack={onBack}
      progress={6 / 10}
      title={frequency === 'daily' ? 'How much each day?' : frequency === 'weekly' ? 'How much each week?' : 'How much each month?'}
      subtitle={
        isFree
          ? `Free plan is limited to €${FREE_PLAN_MAX_AMOUNT}/mo. Upgrade to invest more.`
          : 'You can change or pause this any time.'
      }
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {/* Frequency Toggle */}
          <View style={styles.freqToggleContainer}>
            <Pressable
              style={[styles.freqBtn, frequency === 'monthly' && styles.freqBtnActive]}
              onPress={() => setFrequency('monthly')}
              testID="frequency-monthly"
              accessibilityRole="radio"
              accessibilityState={{ selected: frequency === 'monthly' }}
            >
              <Text style={frequency === 'monthly' ? styles.freqTextActive : styles.freqText}>
                Monthly
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.freqBtn,
                frequency === 'weekly' && styles.freqBtnActive,
                !addOns.weeklyDca && styles.freqBtnDisabled,
              ]}
              onPress={() => addOns.weeklyDca && setFrequency('weekly')}
              disabled={!addOns.weeklyDca}
              testID="frequency-weekly"
              accessibilityRole="radio"
              accessibilityState={{ selected: frequency === 'weekly', disabled: !addOns.weeklyDca }}
            >
              <Text
                style={
                  !addOns.weeklyDca
                    ? styles.freqTextDisabled
                    : frequency === 'weekly'
                    ? styles.freqTextActive
                    : styles.freqText
                }
              >
                Weekly {!addOns.weeklyDca && '(Add-on)'}
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.freqBtn,
                frequency === 'daily' && styles.freqBtnActive,
                !isPremium && styles.freqBtnDisabled,
              ]}
              onPress={() => isPremium && setFrequency('daily')}
              disabled={!isPremium}
              testID="frequency-daily"
              accessibilityRole="radio"
              accessibilityState={{ selected: frequency === 'daily', disabled: !isPremium }}
            >
              <Text
                style={
                  !isPremium
                    ? styles.freqTextDisabled
                    : frequency === 'daily'
                    ? styles.freqTextActive
                    : styles.freqText
                }
              >
                Daily {!isPremium && '(Premium)'}
              </Text>
            </Pressable>
          </View>

          {/* Amount Grid */}
          <View style={styles.grid}>
            {AMOUNTS.map((a) => (
              <AmountPill
                key={a}
                amount={a}
                selected={!isCustom && amount === a}
                onPress={() => selectPreset(a)}
                tag={
                  a === 100
                    ? 'Most popular'
                    : frequency === 'weekly'
                    ? 'per week'
                    : frequency === 'daily'
                    ? 'per day'
                    : 'per month'
                }
              />
            ))}

            <Pressable
              onPress={() => setIsCustom(true)}
              style={[styles.customCard, isCustom && styles.customCardSelected]}
              testID="custom-amount-toggle"
              accessibilityRole="button"
            >
              <Text style={[styles.customTitle, isCustom && { color: COLORS.accent }]}>Custom</Text>
              <Text style={styles.customSubtitle}>Set your own</Text>
            </Pressable>
          </View>

          {/* Custom Input */}
          {isCustom && (
            <View style={styles.inputWrapper}>
              <Text style={styles.inputLabel}>
                Enter {frequency} amount (EUR) 
                {isFree && ` — max €${FREE_PLAN_MAX_AMOUNT}`}
                {frequency === 'daily' && ` — min €${MIN_DAILY_AMOUNT}`}
              </Text>
              <View style={styles.inputRow}>
                <Text style={styles.currencySymbol}>€</Text>
                <TextInput
                  style={styles.input}
                  value={customValue}
                  onChangeText={handleCustomChange}
                  placeholder={isFree ? '500' : '1500'}
                  placeholderTextColor={COLORS.t3}
                  keyboardType="number-pad"
                  autoFocus
                  maxLength={6}
                  testID="custom-amount-input"
                />
              </View>
              
              {isFree && amount && amount >= FREE_PLAN_MAX_AMOUNT && (
                <Text style={styles.limitWarning}>
                  Free plan capped at €{FREE_PLAN_MAX_AMOUNT}. Upgrade to invest more.
                </Text>
              )}
              
              {isBelowMin && (
                <Text style={styles.limitWarning}>
                  Daily DCA requires a minimum of €{MIN_DAILY_AMOUNT} to cover network gas fees.
                </Text>
              )}
            </View>
          )}

          {/* Note Text */}
          <View style={styles.note}>
            <Text style={styles.noteText}>
              {amount && amount > 0 ? (
                <>
                  That is{' '}
                  <Text style={styles.noteStrong}>
                    {fmtEUR(frequency === 'monthly'
                      ? yearly
                      : frequency === 'weekly'
                      ? yearly * 4
                      : yearly * 30)}
                  </Text>{' '}
                  invested over the next 12 months.
                </>
              ) : (
                'Select or enter an amount to continue.'
              )}
            </Text>
          </View>

          {/* Continue Button */}
          <View style={styles.buttonContainer}>
            <Button
              label="Continue"
              disabled={!canContinue}
              onPress={onContinue}
              variant="accent"
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  freqToggleContainer: {
    flexDirection: 'row',
    backgroundColor: COLORS.soft,
    borderRadius: RADIUS.full,
    padding: 4,
    marginBottom: SPACING.s4,
  },
  freqBtn: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: RADIUS.full,
  },
  freqBtnActive: { backgroundColor: COLORS.accent },
  freqBtnDisabled: { opacity: 0.4 },
  freqText: { fontSize: 14, fontWeight: '600', color: COLORS.t2 },
  freqTextActive: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  freqTextDisabled: { fontSize: 14, fontWeight: '600', color: COLORS.t3 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'space-between',
  },
  customCard: {
    flexBasis: '48%',
    minHeight: 104,
    paddingVertical: 16,
    borderRadius: RADIUS.xxl,
    backgroundColor: COLORS.soft,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  customCardSelected: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  customTitle: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.78,
    color: COLORS.t1,
  },
  customSubtitle: { fontSize: 13, fontWeight: '500', color: COLORS.t2 },
  inputWrapper: { marginTop: SPACING.s4 },
  inputLabel: {
    fontSize: 14,
    color: COLORS.t1,
    fontWeight: '600',
    marginBottom: SPACING.s2,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 3,
    borderBottomColor: COLORS.accent,
    paddingBottom: SPACING.s2,
  },
  currencySymbol: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.t1,
    marginRight: 8,
  },
  input: { 
    flex: 1, 
    fontSize: 28, 
    fontWeight: '700', 
    color: COLORS.t1 
  },
  limitWarning: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.danger,
    marginTop: SPACING.s2,
  },
  note: { 
    marginTop: SPACING.s5, 
    alignItems: 'center', 
    minHeight: 20,
    paddingHorizontal: 20,
  },
  noteText: { 
    fontSize: 14, 
    color: COLORS.t2, 
    textAlign: 'center',
    lineHeight: 20,
  },
  noteStrong: { 
    color: COLORS.t1, 
    fontWeight: '700' 
  },
  buttonContainer: {
    marginTop: 'auto',
    paddingTop: SPACING.s5,
    paddingBottom: SPACING.s4,
  },
});