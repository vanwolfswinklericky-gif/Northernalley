import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBaseTransfer, BASE_USDC_ADDRESS } from '../src/lib/wallet-transfer.ts';

const sender = '0x0000000000000000000000000000000000000002';
const recipient = '0x0000000000000000000000000000000000000001';

test('builds a Base ETH transfer using wei', () => {
  const transfer = buildBaseTransfer('ETH', sender, recipient, '0.25');

  assert.equal(transfer.amountUnits, 250000000000000000n);
  assert.equal(transfer.request.to, recipient);
  assert.equal(transfer.request.value, '0x3782dace9d90000');
});

test('builds a Base USDC transfer to the Base token contract', () => {
  const transfer = buildBaseTransfer('USDC', sender, recipient, '12.34');

  assert.equal(transfer.amountUnits, 12340000n);
  assert.equal(transfer.request.to, BASE_USDC_ADDRESS);
  assert.equal(transfer.request.data?.slice(0, 10), '0xa9059cbb');
});

test('rejects invalid addresses, self-sends, zero amounts, and excess precision', () => {
  assert.throws(() => buildBaseTransfer('ETH', sender, 'bad-address', '1'));
  assert.throws(() => buildBaseTransfer('ETH', sender, sender, '1'));
  assert.throws(() => buildBaseTransfer('USDC', sender, recipient, '0'));
  assert.throws(() => buildBaseTransfer('USDC', sender, recipient, '1.0000001'));
});
