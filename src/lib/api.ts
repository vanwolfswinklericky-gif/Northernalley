import { useOfflineMutationStore, type QueuedMutation } from '@/store/offlineMutationStore';
import NetInfo from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';

export class OfflineMutationError extends Error {
  constructor() {
    super('This change was saved and will be sent when your internet connection returns.');
  }
}

export async function apiRequest(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const network = await NetInfo.fetch();
  if (network.isConnected !== true || network.isInternetReachable === false) {
    if (init.method && init.method !== 'GET') {
      queueMutation(url, init);
      throw new OfflineMutationError();
    }
    throw new Error('No internet connection.');
  }

  try {
    return await fetch(url, init);
  } catch (error) {
    if (init.method && init.method !== 'GET') {
      queueMutation(url, init);
      throw new OfflineMutationError();
    }
    throw error;
  }
}

function queueMutation(url: string, init: RequestInit) {
  const headers = init.headers instanceof Headers
    ? Object.fromEntries(init.headers.entries())
    : Array.isArray(init.headers)
      ? Object.fromEntries(init.headers)
      : (init.headers as Record<string, string> | undefined) ?? {};

  const body = typeof init.body === 'string'
    ? init.body
    : init.body == null
      ? ''
      : JSON.stringify(init.body);

  const method = (init.method?.toUpperCase() ?? 'POST') as QueuedMutation['method'];
  const idempotencyKey =
    headers['Idempotency-Key'] ??
    headers['idempotency-key'] ??
    undefined;
  const id = idempotencyKey ?? Crypto.randomUUID();

  useOfflineMutationStore.getState().enqueue({
    id,
    url,
    method,
    headers,
    body,
    idempotencyKey,
  });
}
