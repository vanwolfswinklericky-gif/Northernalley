import { useOfflineMutationStore, type QueuedMutation } from '@/store/offlineMutationStore';
import NetInfo from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';

const API_ORIGIN = new URL(
  process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app',
).origin;

export class OfflineMutationError extends Error {
  constructor() {
    super('This change was saved and will be sent when your internet connection returns.');
  }
}

export class ReviewerReadOnlyError extends Error {
  constructor() {
    super('App Review access is read-only.');
  }
}

interface ApiRequestOptions {
  queueIfOffline?: boolean;
}

export async function apiRequest(
  url: string,
  init: RequestInit = {},
  options: ApiRequestOptions = {},
): Promise<Response> {
  const reviewerSession = useReviewerAuthStore.getState().session;
  const method = init.method?.toUpperCase() ?? 'GET';
  const shouldQueueOffline =
    options.queueIfOffline !== false &&
    method !== 'GET' &&
    url !== `${API_ORIGIN}/api/reviewer-login`;
  if (reviewerSession && method !== 'GET' && url !== `${API_ORIGIN}/api/reviewer-login`) {
    throw new ReviewerReadOnlyError();
  }

  const network = await NetInfo.fetch();
  if (network.isConnected !== true || network.isInternetReachable === false) {
    if (shouldQueueOffline) {
      queueMutation(url, init);
      throw new OfflineMutationError();
    }
    throw new Error('No internet connection.');
  }

  const headers = new Headers(init.headers);
  if (reviewerSession && new URL(url).origin === API_ORIGIN) {
    if (reviewerSession.expiresAt <= Date.now()) {
      useReviewerAuthStore.getState().clearSession();
    } else {
      headers.set('Authorization', `Bearer ${reviewerSession.token}`);
    }
  }

  try {
    return await fetch(url, { ...init, headers });
  } catch (error) {
    if (shouldQueueOffline) {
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
