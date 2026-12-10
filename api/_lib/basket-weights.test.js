import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeBasketWeights } from './basket-weights.js';

const top20Symbols = [
  'BTC', 'ETH', 'USDT', 'BNB', 'XRP',
  'USDC', 'SOL', 'TRX', 'DOGE', 'ADA',
  'BCH', 'LINK', 'AVAX', 'SUI', 'XLM',
  'HBAR', 'SHIB', 'DOT', 'LTC', 'TON',
];

test('normalizes a Top 20 basket stored as symbol strings', () => {
  const result = normalizeBasketWeights('top20', top20Symbols);

  assert.equal(result.length, 20);
  assert.deepEqual(result[0], { symbol: 'BTC', weight: 0.05 });
  assert.ok(Math.abs(result.reduce((sum, asset) => sum + asset.weight, 0) - 1) < 1e-10);
});

test('normalizes a Top 20 basket stored as JSON objects', () => {
  const coins = top20Symbols.map((symbol) => ({ symbol, weight: 0.01 }));
  const result = normalizeBasketWeights('top20', JSON.stringify(coins));

  assert.deepEqual(result[0], { symbol: 'BTC', weight: 0.05 });
  assert.ok(Math.abs(result.reduce((sum, asset) => sum + asset.weight, 0) - 1) < 1e-10);
});

test('rejects duplicate or invalid Top 20 symbols', () => {
  const duplicateSymbols = [...top20Symbols.slice(0, -1), 'BTC'];

  assert.throws(() => normalizeBasketWeights('top20', duplicateSymbols));
  assert.throws(() => normalizeBasketWeights('top20', [...top20Symbols.slice(0, -1), '']));
});
