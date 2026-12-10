import { Container } from '@/components/ui/Container';
import { EmptyState } from '@/components/ui/EmptyState';
import { FloatingTabBar } from '@/components/ui/FloatingTabBar';
import { LineChart } from '@/components/ui/LineChart';
import { ListRow } from '@/components/ui/ListRow';
import { Pills } from '@/components/ui/Pills';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { fmtPct, fmtUSD } from '@/constants/baskets';
import { COLORS, RADIUS, TYPE } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useBalances } from '@/hooks/useBalances';
import { usePortfolioHistory } from '@/hooks/usePortfolioHistory';
import { useTransactions } from '@/hooks/useTransactions';
import type { AnalyticsRange } from '@/types/analytics';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

const SHADES = [COLORS.accent, '#8B5CF6', '#A78BFA', '#C4B5FD', '#DDD6FE'];

export function PerformanceScreen() {
  const { isWideTablet } = useResponsiveLayout();
  const [range, setRange] = useState<AnalyticsRange>('1M');
  const {
    holdings,
    totalValue,
    pricingAvailable,
    unsupportedAssets,
    error: balancesError,
  } = useBalances();
  const {
    data: snapshots = [],
    isLoading: historyLoading,
    isError: historyError,
  } = usePortfolioHistory(range);
  const {
    data: transactions = [],
    isLoading: transactionsLoading,
    isError: transactionsError,
    error: transactionError,
  } = useTransactions();
  const completeSnapshots = snapshots.filter(
    (snapshot) => snapshot.pricingComplete && Number.isFinite(snapshot.value),
  );
  const chartData = completeSnapshots.map((snapshot) => snapshot.value);
  if (!balancesError && pricingAvailable && completeSnapshots.length >= 2) {
    chartData.push(totalValue);
  }
  const hasValueHistory = chartData.length > 1;
  const observedChange = hasValueHistory
    ? chartData[chartData.length - 1] - chartData[0]
    : null;
  const observedChangePct = observedChange != null && chartData[0] > 0
    ? (observedChange / chartData[0]) * 100
    : null;
  const purchaseActivity = transactions.filter(
    (transaction) =>
      transaction.type === 'dca_buy' || transaction.type === 'instant_buy',
  );
  const completedOrderAmount = purchaseActivity
    .filter((transaction) => transaction.status === 'completed')
    .reduce(
      (total, transaction) => total + Number(transaction.amount_usd || 0),
      0,
    );
  const recentPurchases = purchaseActivity.slice(0, 10);

  return (
    <Screen title="Performance" tabs={<FloatingTabBar />}>
      <View style={isWideTablet && styles.summaryGrid}>
        <View style={isWideTablet && styles.summaryColumn}>
          <Container style={styles.mainCard}>
            <Text style={styles.label}>Current known wallet value</Text>
            <Text style={[TYPE.big, styles.totalValue]}>
              {balancesError
                ? 'Unavailable'
                : holdings.length > 0 && holdings.every((holding) => holding.usdValue == null)
                  ? 'Price unavailable'
                  : fmtUSD(totalValue)}
            </Text>
            <Text style={styles.note}>
              {balancesError
                ? 'Couldn’t load wallet balances. Please try again later.'
                : pricingAvailable
                  ? 'This is a live estimate for supported, priced assets. It is not profit or loss.'
                  : 'Some asset prices are unavailable, so this total is partial.'}
              {unsupportedAssets.length > 0
                ? ` Not tracked on Base: ${unsupportedAssets.join(', ')}.`
                : ''}
            </Text>
          </Container>
        </View>

        <View style={isWideTablet && styles.summaryColumn}>
          <SectionHeader title="Observed value change" />
          <Container style={styles.allocationCard}>
            <Text style={styles.totalValue}>
              {historyLoading
                ? 'Loading…'
                : historyError
                  ? 'Unavailable'
                  : observedChange == null
                    ? 'Building history'
                    : `${observedChange >= 0 ? '+' : ''}${fmtUSD(observedChange)}${observedChangePct == null ? '' : ` (${fmtPct(observedChangePct)})`}`}
            </Text>
            <Text style={styles.note}>
              {historyError
                ? 'Couldn’t load portfolio history.'
                : observedChange == null
                  ? 'Hourly value history begins after this update. Earlier wallet values cannot be reconstructed.'
                  : `Compared with the first complete snapshot in ${range}. Includes deposits and withdrawals; this is not investment return.`}
            </Text>
          </Container>
        </View>
      </View>

      <SectionHeader title="Portfolio value history" />
      <Container style={styles.allocationCard}>
        <Pills
          seg
          options={['1D', '1W', '1M', '1Y', 'All']}
          value={range}
          onChange={(value) => setRange(value as AnalyticsRange)}
        />
        {historyLoading && snapshots.length === 0 ? (
          <ActivityIndicator style={styles.chartStatus} color={COLORS.accent} />
        ) : historyError ? (
          <Text style={[styles.note, styles.chartStatus]}>Portfolio history is temporarily unavailable.</Text>
        ) : hasValueHistory ? (
          <>
            <View style={styles.chart}>
              <LineChart data={chartData} height={180} />
            </View>
            <View style={styles.chartValues}>
              <View>
                <Text style={styles.chartValue}>{fmtUSD(chartData[0])}</Text>
                <Text style={styles.chartDate}>
                  {new Date(completeSnapshots[0].timestamp).toLocaleDateString()}
                </Text>
              </View>
              <View style={styles.chartEnd}>
                <Text style={styles.chartValue}>
                  {fmtUSD(chartData[chartData.length - 1])}
                </Text>
                <Text style={styles.chartDate}>Current</Text>
              </View>
            </View>
            {snapshots.some((snapshot) => !snapshot.pricingComplete) && (
              <Text style={styles.note}>
                Some incomplete snapshots are omitted because one or more asset prices were unavailable.
              </Text>
            )}
          </>
        ) : (
          <Text style={[styles.note, styles.chartStatus]}>
            {snapshots.length === 0
              ? 'Your real wallet-value history will appear as hourly snapshots are collected while the app refreshes balances.'
              : 'There is not enough complete wallet-value history for this range yet.'}
          </Text>
        )}
      </Container>

      <SectionHeader title="Completed purchase orders (latest 50)" />
      <Container style={styles.allocationCard}>
        <Text style={styles.totalValue}>
          {transactionsLoading
            ? 'Loading…'
            : transactionsError
              ? 'Unavailable'
              : fmtUSD(completedOrderAmount)}
        </Text>
        <Text style={styles.note}>
          {transactionsError
            ? transactionError instanceof Error
              ? transactionError.message
              : 'Couldn’t load account activity.'
            : 'Total recorded amount for completed purchase orders in the latest 50 account transactions. This is not a return or current investment value.'}
        </Text>
      </Container>

      <SectionHeader title="Recent purchase activity" />
      <Container flush style={styles.activityCard}>
        {transactionsLoading ? (
          <Text style={styles.note}>Loading account activity…</Text>
        ) : transactionsError ? (
          <Text style={styles.note}>
            {transactionError instanceof Error
              ? transactionError.message
              : 'Couldn’t load account activity.'}
          </Text>
        ) : recentPurchases.length === 0 ? (
          <EmptyState
            icon="receipt-outline"
            title="No purchase activity yet"
            message="Your purchases will appear here."
          />
        ) : (
          recentPurchases.map((transaction, index) => (
            <ListRow
              key={transaction.id}
              icon="arrow-up-outline"
              iconColor={COLORS.accent}
              title={transaction.type === 'dca_buy' ? 'Recurring crypto purchase' : 'Crypto purchase'}
              subtitle={new Date(transaction.created_at).toLocaleDateString()}
              value={fmtUSD(Number(transaction.amount_usd))}
              valueSub={transaction.status}
              last={index === recentPurchases.length - 1}
            />
          ))
        )}
      </Container>

      <SectionHeader title="Current allocation" />

      {balancesError ? (
        <Container style={styles.allocationCard}>
          <Text style={styles.note}>Couldn’t load current wallet allocation.</Text>
        </Container>
      ) : holdings.length === 0 ? (
        <Container style={styles.allocationCard}>
          <Text style={styles.note}>No supported Base assets were found in this wallet.</Text>
        </Container>
      ) : (
        <Container style={styles.allocationCard}>
          <View style={styles.bar}>
            {holdings.map((holding, index) => (
              <View
                key={holding.symbol}
                style={{ flex: holding.usdValue ?? 0, backgroundColor: SHADES[index % SHADES.length] }}
              />
            ))}
          </View>

          <View style={styles.legend}>
            {holdings.map((holding, index) => {
              const percentage = holding.usdValue != null && totalValue > 0
                ? (holding.usdValue / totalValue) * 100
                : null;
              return (
                <View key={holding.symbol} style={styles.legendRow}>
                  <View
                    style={[styles.legendDot, { backgroundColor: SHADES[index % SHADES.length] }]}
                  />
                  <Text style={styles.legendName}>{holding.symbol}</Text>
                  <Text style={styles.legendPct}>
                    {percentage == null ? 'Price unavailable' : `${percentage.toFixed(1)}%`}
                  </Text>
                </View>
              );
            })}
          </View>
        </Container>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  summaryGrid: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  summaryColumn: { flex: 1, minWidth: 0 },
  mainCard: {
    padding: 20,
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.card,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 12,
    elevation: 2,
  },
  label: {
    fontSize: 14,
    color: COLORS.t2,
    fontWeight: '500',
  },
  totalValue: {
    fontSize: 40,
    fontWeight: '700',
    color: COLORS.t1,
    letterSpacing: -1,
    marginTop: 4,
  },
  note: {
    marginTop: 8,
    fontSize: 13,
    color: COLORS.t2,
    lineHeight: 18,
  },
  allocationCard: {
    padding: 20,
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.card,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 12,
    elevation: 2,
  },
  chart: { marginTop: 16 },
  chartValues: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  chartValue: { color: COLORS.t2, fontSize: 12, fontWeight: '600' },
  chartDate: { color: COLORS.t2, fontSize: 11, marginTop: 2 },
  chartEnd: { alignItems: 'flex-end' },
  chartStatus: { marginTop: 20 },
  activityCard: {
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.card,
    overflow: 'hidden',
  },
  bar: {
    flexDirection: 'row',
    height: 12,
    borderRadius: 6,
    overflow: 'hidden',
    gap: 2,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 24,
    gap: 16,
  },
  legendRow: {
    width: '47%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  legendName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.t1,
  },
  legendPct: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.t1,
  },
});
