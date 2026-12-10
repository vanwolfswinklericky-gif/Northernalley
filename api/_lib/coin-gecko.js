export const COIN_IDS = {
  ADA: 'cardano',
  AVAX: 'avalanche-2',
  BCH: 'bitcoin-cash',
  BNB: 'binancecoin',
  BTC: 'bitcoin',
  DOGE: 'dogecoin',
  DOT: 'polkadot',
  ETH: 'ethereum',
  HBAR: 'hedera-hashgraph',
  JUP: 'jupiter-exchange-solana',
  LINK: 'chainlink',
  LTC: 'litecoin',
  MIN: 'minswap',
  RAY: 'raydium',
  SHIB: 'shiba-inu',
  SOL: 'solana',
  SUI: 'sui',
  TON: 'the-open-network',
  TRX: 'tron',
  USDC: 'usd-coin',
  USDT: 'tether',
  XLM: 'stellar',
  XRP: 'ripple',
};

const HISTORY_DAYS = {
  '1D': '1',
  '1W': '7',
  '1M': '30',
  '1Y': '365',
  All: 'max',
};

export async function fetchMarketHistory(symbol, range) {
  const coinId = COIN_IDS[symbol];
  const days = HISTORY_DAYS[range];
  if (!coinId || !days) {
    throw new Error('Unsupported asset or history range.');
  }

  const query = new URLSearchParams({ vs_currency: 'usd', days });
  const response = await fetch(
    `https://api.coingecko.com/api/v3/coins/${coinId}/market_chart?${query}`
  );
  if (!response.ok) {
    throw new Error(`CoinGecko history request failed (HTTP ${response.status}).`);
  }

  const result = await response.json();
  if (!Array.isArray(result.prices)) {
    throw new Error('CoinGecko returned invalid market history.');
  }

  return result.prices
    .filter((point) =>
      Array.isArray(point) &&
      Number.isFinite(point[0]) &&
      Number.isFinite(point[1])
    )
    .map(([timestamp, price]) => ({ timestamp, price }));
}
