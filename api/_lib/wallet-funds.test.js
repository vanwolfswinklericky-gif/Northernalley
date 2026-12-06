import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectBaseWalletFunds } from './wallet-funds.js';

const walletAddress = '0x1234567890123456789012345678901234567890';

test('allows closure only when native and all paginated ERC-20 balances are zero', async () => {
  const calls = [];
  const status = await inspectBaseWalletFunds(walletAddress, async (method, params) => {
    calls.push({ method, params });
    if (method === 'eth_getBalance') return '0x0';
    if (params[2].pageKey) {
      return {
        tokenBalances: [{ contractAddress: '0x0000000000000000000000000000000000000002', tokenBalance: '0x0' }],
      };
    }
    return {
      tokenBalances: [{ contractAddress: '0x0000000000000000000000000000000000000001', tokenBalance: '0x0' }],
      pageKey: 'next-page',
    };
  });

  assert.deepEqual(status, { canClose: true, hasNativeBalance: false, erc20Count: 0 });
  assert.equal(calls.filter((call) => call.method === 'alchemy_getTokenBalances').length, 2);
});

test('blocks closure for any positive native or ERC-20 balance', async () => {
  const nativeStatus = await inspectBaseWalletFunds(walletAddress, async (method) => {
    return method === 'eth_getBalance'
      ? '0x1'
      : { tokenBalances: [] };
  });
  const tokenStatus = await inspectBaseWalletFunds(walletAddress, async (method) => {
    return method === 'eth_getBalance'
      ? '0x0'
      : {
        tokenBalances: [
          { contractAddress: '0x0000000000000000000000000000000000000001', tokenBalance: '0x1' },
        ],
      };
  });

  assert.equal(nativeStatus.canClose, false);
  assert.equal(nativeStatus.hasNativeBalance, true);
  assert.equal(tokenStatus.canClose, false);
  assert.equal(tokenStatus.erc20Count, 1);
});

test('fails closed when the wallet address or an RPC balance result is invalid', async () => {
  await assert.rejects(() => inspectBaseWalletFunds('not-a-wallet', async () => '0x0'));
  await assert.rejects(() => inspectBaseWalletFunds(walletAddress, async () => {
    throw new Error('RPC unavailable');
  }));
  await assert.rejects(() => inspectBaseWalletFunds(walletAddress, async (method) => {
    return method === 'eth_getBalance'
      ? '0x0'
      : { tokenBalances: [{ tokenBalance: null, error: 'unavailable' }] };
  }));
});
