// src/screens/app/WalletScreen.tsx

import { Button } from '@/components/ui/Button';
import { CoinBadge } from '@/components/ui/CoinBadge';
import { Container } from '@/components/ui/Container';
import { ListRow } from '@/components/ui/ListRow';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { fmtPct, fmtUSD } from '@/constants/baskets';
import { COLORS, RADIUS } from '@/constants/theme';
import { apiRequest } from '@/lib/api';
import {
  BASE_CHAIN_ID,
  BASE_CHAIN_ID_HEX,
  BASE_USDC_ADDRESS,
  buildBaseTransfer,
  encodeUsdcBalanceOf,
  type TransferAsset,
} from '@/lib/wallet-transfer';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';
import { useBalances } from '@/hooks/useBalances';
import { Ionicons } from '@expo/vector-icons';
import { useEmbeddedEthereumWallet, usePrivy } from '@privy-io/expo';
import { useQueryClient } from '@tanstack/react-query';
import { formatUnits } from 'viem';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';

interface WalletScreenProps {
  onBack: () => void;
  onAsset: (symbol: string) => void;
}

interface TransferReview {
  asset: TransferAsset;
  amount: string;
  recipient: string;
  request: ReturnType<typeof buildBaseTransfer>['request'];
  gasLimit: bigint;
  feeWei: bigint;
  feeUsd: number | null;
  createdAt: number;
}

const qtyFmt = (q: number) => (q < 1 ? q.toFixed(4) : q.toFixed(2));

function rpcQuantity(value: unknown, label: string): bigint {
  if (typeof value !== 'string' || !/^0x[0-9a-f]+$/i.test(value)) {
    throw new Error(`Could not read ${label} from the Base network.`);
  }
  return BigInt(value);
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/user rejected|user denied|request rejected/i.test(message)) {
    return 'You cancelled the transfer in your wallet.';
  }
  return message;
}

export function WalletScreen({ onBack, onAsset }: WalletScreenProps) {
  const { holdings, unsupportedAssets } = useBalances();
  const { user, getAccessToken } = usePrivy();
  const { wallets } = useEmbeddedEthereumWallet();
  const embeddedWallet = wallets?.find((w) => w.walletIndex === 0);
  const walletAddress = embeddedWallet?.address;
  const reviewerSession = useReviewerAuthStore((state) => state.session);
  const queryClient = useQueryClient();

  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [asset, setAsset] = useState<TransferAsset>('ETH');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [prepared, setPrepared] = useState<TransferReview | null>(null);
  const [isReviewing, setIsReviewing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [transactionHash, setTransactionHash] = useState<string | null>(null);
  const [recordWarning, setRecordWarning] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
  }, []);

  const closeSend = () => {
    setSendOpen(false);
    setPrepared(null);
    setSendError(null);
    setTransactionHash(null);
    setRecordWarning(false);
    setCopiedHash(false);
  };

  const reviewTransfer = async () => {
    if (!embeddedWallet || !walletAddress) {
      setSendError('Your embedded wallet is not available. Please try again.');
      return;
    }

    setIsReviewing(true);
    setSendError(null);
    try {
      const transfer = buildBaseTransfer(asset, walletAddress, recipient, amount);
      const provider = await embeddedWallet.getProvider();
      const currentChain = await provider.request({ method: 'eth_chainId' });
      if (typeof currentChain !== 'string') {
        throw new Error('Could not determine the wallet network.');
      }
      if (BigInt(currentChain) !== BigInt(BASE_CHAIN_ID)) {
        await provider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: BASE_CHAIN_ID_HEX }],
        });
      }
      const activeChain = await provider.request({ method: 'eth_chainId' });
      if (typeof activeChain !== 'string' || BigInt(activeChain) !== BigInt(BASE_CHAIN_ID)) {
        throw new Error('Your wallet must be connected to Base to send this asset.');
      }

      const nativeBalance = rpcQuantity(
        await provider.request({
          method: 'eth_getBalance',
          params: [walletAddress, 'latest'],
        }),
        'ETH balance',
      );
      if (asset === 'USDC') {
        const tokenBalance = rpcQuantity(
          await provider.request({
            method: 'eth_call',
            params: [
              {
                to: BASE_USDC_ADDRESS,
                data: encodeUsdcBalanceOf(walletAddress),
              },
              'latest',
            ],
          }),
          'USDC balance',
        );
        if (transfer.amountUnits > tokenBalance) {
          throw new Error('Your USDC balance is too low for this transfer.');
        }
      }

      const estimatedGas = rpcQuantity(
        await provider.request({
          method: 'eth_estimateGas',
          params: [transfer.request],
        }),
        'estimated gas',
      );
      const gasLimit = (estimatedGas * 120n + 99n) / 100n;
      const gasPrice = rpcQuantity(
        await provider.request({ method: 'eth_gasPrice' }),
        'current gas price',
      );
      const feeWei = gasLimit * gasPrice;
      if (asset === 'ETH' && transfer.amountUnits + feeWei > nativeBalance) {
        throw new Error('Your ETH balance must cover both the send amount and network fee.');
      }
      if (asset === 'USDC' && feeWei > nativeBalance) {
        throw new Error('You need ETH on Base to pay the USDC network fee.');
      }

      const ethPrice = holdings.find((holding) => holding.symbol === 'ETH')?.usdPrice;
      const feeEth = Number(formatUnits(feeWei, 18));
      setPrepared({
        asset,
        amount: transfer.amount,
        recipient: recipient.trim(),
        request: transfer.request,
        gasLimit,
        feeWei,
        feeUsd: ethPrice == null ? null : feeEth * ethPrice,
        createdAt: Date.now(),
      });
    } catch (error) {
      setSendError(errorText(error));
    } finally {
      setIsReviewing(false);
    }
  };

  const sendTransfer = async () => {
    if (!prepared || !embeddedWallet || !walletAddress) return;
    if (Date.now() - prepared.createdAt > 60_000) {
      setPrepared(null);
      setSendError('This review expired. Please review the transfer again.');
      return;
    }

    setIsSending(true);
    setSendError(null);
    let hash: string;
    try {
      const provider = await embeddedWallet.getProvider();
      const currentChain = await provider.request({ method: 'eth_chainId' });
      if (typeof currentChain !== 'string') {
        throw new Error('Could not determine the wallet network.');
      }
      if (BigInt(currentChain) !== BigInt(BASE_CHAIN_ID)) {
        await provider.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: BASE_CHAIN_ID_HEX }],
        });
      }
      const activeChain = await provider.request({ method: 'eth_chainId' });
      if (typeof activeChain !== 'string' || BigInt(activeChain) !== BigInt(BASE_CHAIN_ID)) {
        throw new Error('Your wallet must be connected to Base to send this asset.');
      }

      const currentTransfer = buildBaseTransfer(
        prepared.asset,
        walletAddress,
        prepared.recipient,
        prepared.amount,
      );
      const nativeBalance = rpcQuantity(
        await provider.request({
          method: 'eth_getBalance',
          params: [walletAddress, 'latest'],
        }),
        'ETH balance',
      );
      if (prepared.asset === 'USDC') {
        const tokenBalance = rpcQuantity(
          await provider.request({
            method: 'eth_call',
            params: [
              {
                to: BASE_USDC_ADDRESS,
                data: encodeUsdcBalanceOf(walletAddress),
              },
              'latest',
            ],
          }),
          'USDC balance',
        );
        if (currentTransfer.amountUnits > tokenBalance) {
          throw new Error('Your USDC balance is too low for this transfer.');
        }
      }

      const latestGasEstimate = rpcQuantity(
        await provider.request({
          method: 'eth_estimateGas',
          params: [prepared.request],
        }),
        'estimated gas',
      );
      const latestGasPrice = rpcQuantity(
        await provider.request({ method: 'eth_gasPrice' }),
        'current gas price',
      );
      const latestGasLimit = (latestGasEstimate * 120n + 99n) / 100n;
      const latestFee = latestGasLimit * latestGasPrice;
      if (
        latestGasLimit > prepared.gasLimit ||
        latestFee > (prepared.feeWei * 110n) / 100n
      ) {
        setPrepared(null);
        throw new Error('Network costs changed. Review the transfer again before sending.');
      }
      if (prepared.asset === 'ETH' && currentTransfer.amountUnits + latestFee > nativeBalance) {
        throw new Error('Your ETH balance must cover both the send amount and network fee.');
      }
      if (prepared.asset === 'USDC' && latestFee > nativeBalance) {
        throw new Error('You need ETH on Base to pay the USDC network fee.');
      }

      const result = await provider.request({
        method: 'eth_sendTransaction',
        params: [
          {
            ...prepared.request,
            gas: `0x${prepared.gasLimit.toString(16)}`,
          },
        ],
      });
      if (typeof result !== 'string' || !/^0x[a-f0-9]{64}$/i.test(result)) {
        throw new Error('The wallet did not return a valid transaction hash.');
      }
      hash = result;
      setTransactionHash(hash);
    } catch (error) {
      setSendError(errorText(error));
      setIsSending(false);
      return;
    }
    setIsSending(false);

    try {
      const accessToken = await getAccessToken();
      if (!accessToken) throw new Error('Transfer submitted, but activity could not be saved.');
      const unitPrice =
        prepared.asset === 'USDC'
          ? holdings.find((holding) => holding.symbol === 'USDC')?.usdPrice ?? 1
          : holdings.find((holding) => holding.symbol === 'ETH')?.usdPrice ?? 0;
      const response = await apiRequest(
        `${process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app'}/api/transactions`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': hash,
          },
          body: JSON.stringify({
            chainId: BASE_CHAIN_ID,
            txHash: hash,
            asset: prepared.asset,
            amount: prepared.amount,
            amountUsd: Number(prepared.amount) * unitPrice,
            recipientAddress: prepared.recipient,
          }),
        },
      );
      if (!response.ok) throw new Error(`Activity sync failed (HTTP ${response.status}).`);
      await queryClient.invalidateQueries({
        queryKey: ['transactions', reviewerSession?.userId ?? user?.id],
      });
    } catch (error) {
      console.warn('Unable to save submitted wallet transfer to activity:', error);
      setRecordWarning(true);
    }
  };

  const copyTransactionHash = async () => {
    if (!transactionHash) return;
    try {
      await Clipboard.setStringAsync(transactionHash);
      setCopiedHash(true);
    } catch (error) {
      console.warn('Failed to copy transaction hash:', error);
      Alert.alert('Unable to copy', 'Please try copying the transaction hash again.');
    }
  };

  const openExplorer = async () => {
    if (!transactionHash) return;
    try {
      await Linking.openURL(`https://basescan.org/tx/${transactionHash}`);
    } catch (error) {
      console.warn('Unable to open BaseScan:', error);
      Alert.alert('Unable to open BaseScan', 'Please try again later.');
    }
  };

  const copy = async () => {
    if (!walletAddress) return;
    try {
      await Clipboard.setStringAsync(walletAddress);
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      console.warn('Failed to copy wallet address:', error);
      Alert.alert('Unable to copy', 'Please try copying your wallet address again.');
    }
  };

  if (!walletAddress) {
    return (
      <Screen onBack={onBack} title="Wallet">
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.accent} />
          <Text style={styles.loadingText}>Loading wallet...</Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      onBack={onBack}
      title="Your Wallet"
      subtitle="Receive ETH or USDC on Base. Other networks or tokens may not appear in your app balance."
    >
      {/* QR & Address Card */}
      <Container style={styles.qrCard}>
        <View style={styles.qrWrap}>
          <QRCode
            value={walletAddress}
            size={180}
            color={COLORS.t1}
            backgroundColor="#fff"
          />
        </View>

        <View style={styles.addressRow}>
          <Text style={styles.address} numberOfLines={1}>
            {walletAddress.slice(0, 6)}…{walletAddress.slice(-4)}
          </Text>
          <Pressable onPress={copy} style={styles.copyBtn}>
            <Ionicons
              name={copied ? 'checkmark' : 'copy'}
              size={16}
              color="#fff"
            />
            <Text style={styles.copyText}>{copied ? 'Copied' : 'Copy'}</Text>
          </Pressable>
        </View>
        
        <Text style={styles.networkText}>Network: Base mainnet</Text>
      </Container>

      {/* Action Buttons */}
      <View style={styles.actionsRow}>
        <View style={{ flex: 1 }}>
          <Button 
            label="Copy address"
            icon="arrow-down-outline" 
            onPress={copy} 
            variant="accent"
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            label={sendOpen ? 'Close send' : 'Send'}
            variant="secondary"
            icon="arrow-up-outline"
            disabled={!!reviewerSession || isReviewing || isSending}
            onPress={() => sendOpen ? closeSend() : setSendOpen(true)}
          />
        </View>
      </View>

      {sendOpen && (
        <Container style={styles.sendPanel}>
          <Text style={styles.sendTitle}>
            {transactionHash ? 'Transfer submitted' : prepared ? 'Review transfer' : 'Send crypto'}
          </Text>

          {transactionHash ? (
            <View>
              <Text style={styles.sendDescription}>
                {prepared?.amount ?? amount} {prepared?.asset ?? asset} sent on Base. The transaction may
                take time to confirm.
              </Text>
              <Text style={styles.transactionHash} selectable>{transactionHash}</Text>
              <View style={styles.reviewActions}>
                <Button
                  label={copiedHash ? 'Copied hash' : 'Copy hash'}
                  variant="secondary"
                  small
                  onPress={copyTransactionHash}
                />
                <Button label="View on BaseScan" small onPress={openExplorer} />
              </View>
              {recordWarning && (
                <Text style={styles.sendWarning}>
                  Transfer submitted, but it could not be added to Activity. Keep the transaction hash above.
                </Text>
              )}
            </View>
          ) : prepared ? (
            <View>
              <Text style={styles.sendDescription}>
                Check every detail. Crypto transfers cannot be reversed.
              </Text>
              <Text style={styles.reviewLabel}>Asset and amount</Text>
              <Text style={styles.reviewValue}>{prepared.amount} {prepared.asset}</Text>
              <Text style={styles.reviewLabel}>Network</Text>
              <Text style={styles.reviewValue}>Base mainnet</Text>
              <Text style={styles.reviewLabel}>Recipient</Text>
              <Text style={styles.reviewAddress} selectable>{prepared.recipient}</Text>
              <Text style={styles.reviewLabel}>Estimated network fee</Text>
              <Text style={styles.reviewValue}>
                {Number(formatUnits(prepared.feeWei, 18)).toFixed(6)} ETH
                {prepared.feeUsd == null ? '' : ` (about ${fmtUSD(prepared.feeUsd)})`}
              </Text>
              <Text style={styles.sendDescription}>
                Fee is paid separately in ETH and may change before confirmation.
              </Text>
              <View style={styles.reviewActions}>
                <Button
                  label="Back"
                  variant="secondary"
                  small
                  disabled={isSending}
                  onPress={() => {
                    setPrepared(null);
                    setSendError(null);
                  }}
                />
                <Button
                  label="Confirm & send"
                  loading={isSending}
                  disabled={isSending}
                  small
                  onPress={sendTransfer}
                />
              </View>
            </View>
          ) : (
            <View>
              <Text style={styles.sendDescription}>
                Send ETH or USDC on Base only. Sending on another network may result in lost funds.
              </Text>
              <Text style={styles.reviewLabel}>Asset</Text>
              <View style={styles.assetChoices}>
                {(['ETH', 'USDC'] as const).map((option) => (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected: asset === option }}
                    disabled={isReviewing}
                    onPress={() => {
                      setAsset(option);
                      setSendError(null);
                    }}
                    style={[styles.assetChoice, asset === option && styles.assetChoiceSelected]}
                  >
                    <Text style={[styles.assetChoiceText, asset === option && styles.assetChoiceTextSelected]}>
                      {option}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.reviewLabel}>Recipient address</Text>
              <TextInput
                accessibilityLabel="Recipient Base address"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="0x..."
                placeholderTextColor={COLORS.t3}
                value={recipient}
                editable={!isReviewing}
                onChangeText={(value) => {
                  setRecipient(value);
                  setSendError(null);
                }}
                style={styles.sendInput}
              />
              <Text style={styles.reviewLabel}>Amount</Text>
              <TextInput
                accessibilityLabel={`Amount in ${asset}`}
                keyboardType="decimal-pad"
                placeholder={asset === 'USDC' ? '0.00' : '0.0000'}
                placeholderTextColor={COLORS.t3}
                value={amount}
                editable={!isReviewing}
                onChangeText={(value) => {
                  setAmount(value);
                  setSendError(null);
                }}
                style={styles.sendInput}
              />
              {sendError && <Text style={styles.sendError}>{sendError}</Text>}
              <Button
                label="Review transfer"
                loading={isReviewing}
                disabled={isReviewing || !recipient.trim() || !amount.trim()}
                onPress={reviewTransfer}
              />
            </View>
          )}
          {sendError && prepared && <Text style={styles.sendError}>{sendError}</Text>}
        </Container>
      )}

      {/* Balances List */}
      <SectionHeader title="Your Balances" />
      {unsupportedAssets.length > 0 && (
        <Text style={styles.networkText}>
          We couldn’t track these basket assets on Base: {unsupportedAssets.join(', ')}.
        </Text>
      )}

      <Container flush style={styles.balancesCard}>
        {holdings.map((h, i) => {
          const isUp = (h.change24h ?? 0) >= 0;
          return (
            <ListRow
              key={h.symbol}
              leading={<CoinBadge symbol={h.symbol} size={40} />}
              title={h.symbol}
              subtitle={`${qtyFmt(h.amount)} ${h.symbol}`}
              value={h.usdValue == null ? 'Price unavailable' : fmtUSD(h.usdValue)}
              valueSub={h.change24h == null ? undefined : fmtPct(h.change24h)}
              valueTone={h.change24h == null ? undefined : isUp ? 'up' : 'down'}
              onPress={() => onAsset(h.symbol)}
              last={i === holdings.length - 1}
            />
          );
        })}
      </Container>

      {/* Toast */}
      {copied && (
        <View style={styles.toast}>
          <Ionicons name="checkmark-circle" size={16} color="#fff" />
          <Text style={styles.toastText}>Address copied to clipboard</Text>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { 
    flex: 1, 
    justifyContent: 'center', 
    alignItems: 'center' 
  },
  loadingText: { 
    marginTop: 16, 
    color: COLORS.t2, 
    fontWeight: '500' 
  },
  qrCard: {
    alignItems: 'center',
    padding: 24,
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.card,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 12,
    elevation: 2,
  },
  qrWrap: {
    padding: 16,
    borderRadius: RADIUS.lg,
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: COLORS.accentMedium,
    marginBottom: 24,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.bg,
    borderRadius: 999,
    paddingLeft: 18,
    paddingRight: 6,
    paddingVertical: 6,
    width: '100%',
    maxWidth: 340,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  address: {
    flex: 1,
    fontFamily: 'Courier',
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.t1,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 14,
    height: 36,
    backgroundColor: COLORS.accent,
  },
  copyText: { 
    color: '#fff', 
    fontSize: 13, 
    fontWeight: '700' 
  },
  networkText: {
    fontSize: 12,
    color: COLORS.t3,
    marginTop: 16,
    fontWeight: '500',
  },
  actionsRow: { 
    flexDirection: 'row', 
    gap: 12, 
    marginTop: 8,
    marginBottom: 24,
  },
  sendPanel: {
    marginBottom: 24,
    padding: 20,
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.card,
    gap: 12,
  },
  sendTitle: {
    color: COLORS.t1,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  sendDescription: {
    color: COLORS.t2,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 12,
  },
  reviewLabel: {
    color: COLORS.t3,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 10,
    marginBottom: 6,
  },
  reviewValue: {
    color: COLORS.t1,
    fontSize: 15,
    fontWeight: '600',
  },
  reviewAddress: {
    color: COLORS.t1,
    fontFamily: 'Courier',
    fontSize: 13,
    lineHeight: 20,
  },
  assetChoices: {
    flexDirection: 'row',
    gap: 10,
  },
  assetChoice: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.lg,
  },
  assetChoiceSelected: {
    backgroundColor: COLORS.soft,
    borderColor: COLORS.accent,
  },
  assetChoiceText: {
    color: COLORS.t2,
    fontWeight: '600',
  },
  assetChoiceTextSelected: {
    color: COLORS.accent,
  },
  sendInput: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.lg,
    color: COLORS.t1,
    fontSize: 15,
  },
  sendError: {
    color: COLORS.danger,
    fontSize: 13,
    marginTop: 12,
    marginBottom: 12,
  },
  sendWarning: {
    color: COLORS.t2,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 12,
  },
  reviewActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 20,
    flexWrap: 'wrap',
  },
  transactionHash: {
    color: COLORS.t1,
    fontFamily: 'Courier',
    fontSize: 12,
    lineHeight: 18,
    marginVertical: 8,
  },
  balancesCard: {
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.card,
    overflow: 'hidden',
  },
  toast: {
    position: 'absolute',
    bottom: 40,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: COLORS.accent,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  toastText: { 
    color: '#fff', 
    fontSize: 14, 
    fontWeight: '600' 
  },
});