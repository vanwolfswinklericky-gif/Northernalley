// src/screens/app/AssetDetailScreen.tsx

import { Button } from '@/components/ui/Button';
import { CoinBadge } from '@/components/ui/CoinBadge';
import { Container } from '@/components/ui/Container';
import { LineChart } from '@/components/ui/LineChart';
import { Pills } from '@/components/ui/Pills';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SummaryRows } from '@/components/ui/SummaryRows';
import { fmtPct, fmtUSD } from '@/constants/baskets';
import { COLORS, RADIUS, TYPE } from '@/constants/theme';
import { useAssetHistory } from '@/hooks/useAssetHistory';
import { useBalances } from '@/hooks/useBalances';
import type { AnalyticsRange } from '@/types/analytics';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

interface AssetDetailScreenProps {
  symbol: string;
  onBack: () => void;
  onBuyMore: () => void;
}

const COIN_NAMES: Record<string, string> = {
  BTC: 'Bitcoin',
  ETH: 'Ethereum',
  SOL: 'Solana',
  USDC: 'USD Coin',
  BNB: 'BNB',
  XRP: 'XRP',
  ADA: 'Cardano',
  AVAX: 'Avalanche',
  LINK: 'Chainlink',
  DOT: 'Polkadot',
};

export function AssetDetailScreen({ symbol, onBack, onBuyMore }: AssetDetailScreenProps) {
  const { holdings, totalValue } = useBalances();
  const [range, setRange] = useState<AnalyticsRange>('1M');
  const {
    data: marketHistory = [],
    isLoading: historyLoading,
    isError: historyError,
  } = useAssetHistory(symbol, range);

  const holding = holdings.find((h) => h.symbol === symbol);
  const amount = holding?.amount ?? 0;
  const price = holding?.usdPrice ?? null;
  const value = holding?.usdValue ?? 0;
  const change = holding?.change24h ?? null;
  const share = totalValue > 0 ? (value / totalValue) * 100 : 0;
  const isPositive = (change ?? 0) >= 0;
  const chartData = marketHistory.map((point) => point.price);
  const rangeChange = chartData.length > 1 && chartData[0] > 0
    ? ((chartData[chartData.length - 1] - chartData[0]) / chartData[0]) * 100
    : null;

  return (
    <Screen
      onBack={onBack}
      right={
        <Pressable style={styles.iconBtn} hitSlop={8}>
          <Ionicons name="star-outline" size={20} color={COLORS.t1} />
        </Pressable>
      }
      footer={
        <View style={{ paddingBottom: 24 }}>
          <Button label={`Buy More ${symbol}`} onPress={onBuyMore} variant="accent" />
        </View>
      }
    >
      {/* --- Header --- */}
      <View style={styles.header}>
        <CoinBadge symbol={symbol} size={56} />
        <View style={{ flex: 1 }}>
          <Text style={styles.coinName}>{COIN_NAMES[symbol] ?? symbol}</Text>
          <Text style={styles.symbol}>{symbol}</Text>
        </View>
      </View>

      {/* --- Live Price Hero --- */}
      <View style={styles.hero}>
        <View style={styles.liveRow}>
          <View style={styles.liveDot} />
          <Text style={styles.liveLabel}>Live price</Text>
        </View>
        <Text style={[TYPE.big, styles.price]}>
          {price == null ? 'Price unavailable' : fmtUSD(price)}
        </Text>
        {change == null ? (
          <Text style={styles.historyMessage}>24-hour price change is unavailable.</Text>
        ) : (
          <View style={[styles.chip, isPositive ? styles.chipUp : styles.chipDown]}>
            <Ionicons
              name={isPositive ? 'trending-up' : 'trending-down'}
              size={14}
              color={isPositive ? COLORS.up : COLORS.down}
            />
            <Text style={[styles.chipText, { color: isPositive ? COLORS.up : COLORS.down }]}>
              {fmtPct(change)} today
            </Text>
          </View>
        )}
      </View>

      <Pills
        seg
        options={['1D', '1W', '1M', '1Y', 'All']}
        value={range}
        onChange={(value) => setRange(value as AnalyticsRange)}
      />

      <View style={{ marginHorizontal: -16, marginVertical: 24 }}>
        {historyLoading ? (
          <ActivityIndicator color={COLORS.accent} />
        ) : historyError ? (
          <Text style={styles.historyMessage}>Market history is temporarily unavailable.</Text>
        ) : chartData.length < 2 ? (
          <Text style={styles.historyMessage}>There isn’t enough market history for this range.</Text>
        ) : (
          <>
            <LineChart data={chartData} height={180} />
            <Text style={styles.historyCaption}>
              {rangeChange == null ? `Market prices for ${range}` : `${fmtPct(rangeChange)} over ${range}`}
            </Text>
            <View style={styles.historyValues}>
              <View>
                <Text style={styles.historyValue}>{fmtUSD(chartData[0])}</Text>
                <Text style={styles.historyDate}>
                  {new Date(marketHistory[0].timestamp).toLocaleDateString()}
                </Text>
              </View>
              <View style={styles.historyEnd}>
                <Text style={styles.historyValue}>
                  {fmtUSD(chartData[chartData.length - 1])}
                </Text>
                <Text style={styles.historyDate}>
                  {new Date(marketHistory[marketHistory.length - 1].timestamp).toLocaleDateString()}
                </Text>
              </View>
            </View>
          </>
        )}
      </View>

      {/* --- Your Holdings --- */}
      <SectionHeader title="Your holdings" />
      
      <Container style={styles.card}>
        <View style={styles.valueRow}>
          <View>
            <Text style={styles.valueLabel}>Current Value</Text>
            <Text style={styles.valueBig}>{fmtUSD(value)}</Text>
          </View>
          <View style={styles.shareBadge}>
            <Text style={styles.shareText}>{share.toFixed(1)}%</Text>
          </View>
        </View>

        <View style={styles.divider} />

        <SummaryRows
          rows={[
            ['Quantity', `${amount.toFixed(4)} ${symbol}`],
            ['Price', price == null ? 'Unavailable' : fmtUSD(price)],
            ['Portfolio share', `${share.toFixed(1)}%`],
          ]}
        />
      </Container>
    </Screen>
  );
}

const styles = StyleSheet.create({
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 16,
    marginBottom: 32,
  },
  coinName: { 
    fontSize: 24, 
    fontWeight: '700', 
    color: COLORS.t1,
    letterSpacing: -0.5,
  },
  symbol: { 
    fontSize: 14, 
    color: COLORS.t2, 
    fontWeight: '600', 
    marginTop: 2 
  },
  hero: {
    alignItems: 'flex-start',
  },
  liveRow: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 6,
    marginBottom: 4,
  },
  liveDot: { 
    width: 8, 
    height: 8, 
    borderRadius: 4, 
    backgroundColor: COLORS.up 
  },
  liveLabel: { 
    fontSize: 13, 
    color: COLORS.t2, 
    fontWeight: '600' 
  },
  historyMessage: {
    color: COLORS.t2,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    paddingVertical: 20,
  },
  historyCaption: {
    color: COLORS.t2,
    fontSize: 12,
    marginTop: 8,
    textAlign: 'right',
  },
  historyValues: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 8,
  },
  historyEnd: { alignItems: 'flex-end' },
  historyValue: { color: COLORS.t1, fontSize: 13, fontWeight: '600' },
  historyDate: { color: COLORS.t2, fontSize: 11, marginTop: 2 },
  price: {
    fontSize: 44,
    fontWeight: '800',
    color: COLORS.t1,
    letterSpacing: -1,
    marginBottom: 12,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  chipUp: { backgroundColor: COLORS.upSoft },
  chipDown: { backgroundColor: COLORS.downSoft },
  chipText: { fontSize: 14, fontWeight: '700' },
  card: {
    padding: 20,
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.card,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 12,
    elevation: 2,
  },
  valueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  valueLabel: { 
    fontSize: 13, 
    color: COLORS.t2, 
    fontWeight: '500',
    marginBottom: 4,
  },
  valueBig: { 
    fontSize: 28, 
    fontWeight: '700', 
    letterSpacing: -0.5, 
    color: COLORS.t1 
  },
  shareBadge: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  shareText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentText,
  },
  divider: { 
    height: 1, 
    backgroundColor: COLORS.line, 
    marginVertical: 20 
  },
});