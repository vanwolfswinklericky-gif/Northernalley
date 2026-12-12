import {
  encodeFunctionData,
  isAddress,
  parseAbi,
  parseUnits,
  type Address,
  type Hex,
} from 'viem';

export const BASE_CHAIN_ID = 8453;
export const BASE_CHAIN_ID_HEX = '0x2105';
export const BASE_USDC_ADDRESS: Address = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

const USDC_ABI = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
]);

export type TransferAsset = 'ETH' | 'USDC';

export interface BaseTransferRequest {
  from: Address;
  to: Address;
  value?: Hex;
  data?: Hex;
}

export function encodeUsdcBalanceOf(address: string): Hex {
  if (!isAddress(address)) {
    throw new Error('Invalid wallet address.');
  }
  return encodeFunctionData({
    abi: USDC_ABI,
    functionName: 'balanceOf',
    args: [address],
  });
}

export function buildBaseTransfer(
  asset: TransferAsset,
  sender: string,
  recipient: string,
  rawAmount: string,
): { amount: string; amountUnits: bigint; request: BaseTransferRequest } {
  const amount = rawAmount.trim().replace(/^\./, '0.');
  const decimals = asset === 'USDC' ? 6 : 18;

  if (!isAddress(sender) || !isAddress(recipient)) {
    throw new Error('Enter a valid wallet address.');
  }
  if (sender.toLowerCase() === recipient.toLowerCase()) {
    throw new Error('You cannot send to your own wallet.');
  }
  if (!/^\d+(?:\.\d+)?$/.test(amount) || (amount.split('.')[1]?.length ?? 0) > decimals) {
    throw new Error(`Enter a valid ${asset} amount with up to ${decimals} decimal places.`);
  }

  const amountUnits = parseUnits(amount, decimals);
  if (amountUnits <= 0n) {
    throw new Error('Enter an amount greater than zero.');
  }

  if (asset === 'ETH') {
    return {
      amount,
      amountUnits,
      request: {
        from: sender,
        to: recipient,
        value: `0x${amountUnits.toString(16)}`,
      },
    };
  }

  return {
    amount,
    amountUnits,
    request: {
      from: sender,
      to: BASE_USDC_ADDRESS,
      data: encodeFunctionData({
        abi: USDC_ABI,
        functionName: 'transfer',
        args: [recipient, amountUnits],
      }),
    },
  };
}
