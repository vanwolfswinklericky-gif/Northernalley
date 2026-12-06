const ADDRESS_PATTERN = /^0x[0-9a-f]{40}$/i;
const MAX_TOKEN_PAGES = 100;

async function getRpcResult(method, params) {
  const apiKey = process.env.ALCHEMY_API_KEY;
  if (!apiKey) throw new Error('ALCHEMY_API_KEY is not configured.');

  const response = await fetch(`https://base-mainnet.g.alchemy.com/v2/${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!response.ok) throw new Error(`Base RPC request failed (HTTP ${response.status}).`);

  const payload = await response.json();
  if (!payload || payload.error || !Object.hasOwn(payload, 'result')) {
    throw new Error(`Base RPC ${method} returned an invalid response.`);
  }
  return payload.result;
}

export async function inspectBaseWalletFunds(address, callRpc = getRpcResult) {
  if (typeof address !== 'string' || !ADDRESS_PATTERN.test(address)) {
    throw new Error('A valid wallet address is required to verify account funds.');
  }

  const nativeBalance = await callRpc('eth_getBalance', [address, 'latest']);
  if (typeof nativeBalance !== 'string' || BigInt(nativeBalance) < 0n) {
    throw new Error('Base RPC returned an invalid native balance.');
  }

  let pageKey;
  let pageCount = 0;
  let erc20Count = 0;
  const seenPageKeys = new Set();

  do {
    if (pageCount >= MAX_TOKEN_PAGES) {
      throw new Error('Base token balance scan exceeded the supported page limit.');
    }

    const options = { maxCount: 100 };
    if (pageKey) options.pageKey = pageKey;
    const result = await callRpc('alchemy_getTokenBalances', [address, 'erc20', options]);
    if (!result || !Array.isArray(result.tokenBalances)) {
      throw new Error('Base RPC returned an invalid ERC-20 balance response.');
    }

    for (const token of result.tokenBalances) {
      if (token.error || typeof token.tokenBalance !== 'string') {
        throw new Error('Base RPC could not verify every ERC-20 balance.');
      }
      if (BigInt(token.tokenBalance) > 0n) erc20Count += 1;
    }

    pageCount += 1;
    pageKey = result.pageKey;
    if (pageKey) {
      if (typeof pageKey !== 'string' || seenPageKeys.has(pageKey)) {
        throw new Error('Base RPC returned an invalid ERC-20 pagination cursor.');
      }
      seenPageKeys.add(pageKey);
    }
  } while (pageKey);

  return {
    canClose: BigInt(nativeBalance) === 0n && erc20Count === 0,
    hasNativeBalance: BigInt(nativeBalance) > 0n,
    erc20Count,
  };
}
