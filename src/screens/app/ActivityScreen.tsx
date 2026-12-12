// src/screens/app/ActivityScreen.tsx

import { Container } from '@/components/ui/Container';
import { EmptyState } from '@/components/ui/EmptyState';
import { FloatingTabBar } from '@/components/ui/FloatingTabBar';
import { ListRow } from '@/components/ui/ListRow';
import { Pills } from '@/components/ui/Pills';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { fmtUSD } from '@/constants/baskets';
import { COLORS } from '@/constants/theme';
import { useTransactions, type Transaction } from '@/hooks/useTransactions';
import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, View } from 'react-native';

const FILTER_MAP: Record<string, string | undefined> = {
  All: undefined,
  Purchases: 'purchases',
  Fees: 'fee',
  Withdrawals: 'withdrawal',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function monthLabel(iso: string) {
  const d = new Date(iso);
  return MONTHS[d.getMonth()] ?? '';
}

function dateLabel(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

async function openBaseScan(txHash: string) {
  try {
    await Linking.openURL(`https://basescan.org/tx/${txHash}`);
  } catch (error) {
    console.warn('Unable to open BaseScan:', error);
    Alert.alert('Unable to open BaseScan', 'Please try again later.');
  }
}

export function ActivityScreen() {
  const [filter, setFilter] = useState('All');
  const { data: transactions, isLoading } = useTransactions(FILTER_MAP[filter]);

  const tabs = <FloatingTabBar />;

  const grouped = (transactions ?? []).reduce<Record<string, Transaction[]>>((acc, t) => {
    const month = monthLabel(t.created_at);
    (acc[month] = acc[month] ?? []).push(t);
    return acc;
  }, {});

  return (
    <Screen title="Activity" tabs={tabs}>
      <Pills
        options={['All', 'Purchases', 'Fees', 'Withdrawals']}
        value={filter}
        onChange={setFilter}
      />

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.accent} />
        </View>
      ) : (transactions ?? []).length === 0 ? (
        <Container style={{ marginTop: 24 }}>
          <EmptyState
            icon="receipt-outline"
            title="No activity yet"
            message="There are no transactions in this category yet."
          />
        </Container>
      ) : (
        Object.entries(grouped).map(([month, items]) => (
          <View key={month}>
            <SectionHeader title={month} />
            <Container flush>
              {items.map((t, i) => {
                const isCryptoSend = t.metadata?.kind === 'crypto_send';
                const txHash = isCryptoSend && /^0x[a-f0-9]{64}$/i.test(t.metadata?.txHash ?? '')
                  ? t.metadata?.txHash
                  : undefined;
                const recipient = t.metadata?.recipientAddress;
                const subtitle = isCryptoSend
                  ? `${dateLabel(t.created_at)} · ${t.status}${recipient ? ` · to ${recipient.slice(0, 6)}…${recipient.slice(-4)}` : ''}`
                  : `${dateLabel(t.created_at)}${t.status ? ` · ${t.status}` : ''}`;

                return (
                  <ListRow
                    key={t.id}
                    icon={isCryptoSend ? 'arrow-up-outline' : t.type === 'dca_buy' ? 'arrow-down-outline' : 'pricetag-outline'}
                    iconColor={isCryptoSend ? COLORS.down : COLORS.up}
                    title={
                      isCryptoSend
                        ? `Send ${t.metadata?.asset ?? 'crypto'}`
                        : t.type === 'dca_buy'
                          ? 'Recurring crypto purchase'
                          : t.type === 'instant_buy'
                            ? 'Crypto purchase'
                            : t.type === 'fee'
                              ? 'Service fee'
                              : t.type === 'subscription'
                                ? 'Subscription'
                                : 'Withdrawal'
                    }
                    subtitle={subtitle}
                    value={
                      isCryptoSend && t.metadata?.amount && t.metadata.asset
                        ? `${t.metadata.amount} ${t.metadata.asset}`
                        : (t.type === 'fee' || t.type === 'withdrawal' ? '−' : '') + fmtUSD(t.amount_usd)
                    }
                    valueSub={
                      isCryptoSend
                        ? 'Base transfer'
                        : t.type === 'dca_buy'
                          ? 'recurring purchase'
                          : t.type === 'instant_buy'
                            ? 'one-time purchase'
                            : t.type.replace('_', ' ')
                    }
                    valueTone={isCryptoSend ? 'down' : undefined}
                    onPress={txHash ? () => { void openBaseScan(txHash); } : undefined}
                    chevron={!!txHash}
                    last={i === items.length - 1}
                  />
                );
              })}
            </Container>
          </View>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { paddingVertical: 60, alignItems: 'center' },
});