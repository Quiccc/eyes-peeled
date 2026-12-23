import Constants from 'expo-constants';
import { getCalendars } from 'expo-localization';
import { Platform } from 'react-native';

import { clearTokens, getTokens, saveTokens } from '@/auth/token-store';
import { currentLocale, t } from '@/i18n';
import { setUpdateRequired } from '@/lib/update-required';

import type { ApiErrorBody, AuthTokens } from './types';

const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** `message` is set when the account was banned: the server's explanation, to show the player. */
type AuthFailureListener = (banned?: { message: string }) => void;
let onAuthFailure: AuthFailureListener | null = null;

/** Called when the session can't be refreshed or the account is banned; AuthProvider signs the user out. */
export function setAuthFailureListener(listener: AuthFailureListener | null) {
  onAuthFailure = listener;
}

/** The error for a failed response, with the server's code and message when it sent them. */
async function toApiError(res: Response): Promise<ApiError> {
  let err: ApiErrorBody = { code: 'http_error', message: t('errors.requestFailed', { status: res.status }) };
  try {
    err = (await res.json()) as ApiErrorBody;
  } catch {
    // non-JSON error body
  }
  // This build is below MIN_APP_VERSION: every request fails until the player updates.
  if (res.status === 426) setUpdateRequired();
  return new ApiError(res.status, err.code, err.message);
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** JSON body */
  body?: unknown;
  /** Multipart body (takes precedence over `body`) */
  form?: FormData;
  query?: Record<string, string | number | null | undefined>;
  /** Skip the Authorization header (sign-in / refresh) */
  anonymous?: boolean;
  /** Abort after this many ms. Defaults to 15 s for JSON and 60 s for uploads. */
  timeoutMs?: number;
};

/**
 * Sent on every request: the version lets the server reject outdated builds (426 upgrade_required),
 * the language gets words, verdicts and error messages back in the app's language.
 */
/** The device's IANA time zone. The server uses it to bring the day's words around local noon. */
function timeZone(): Record<string, string> {
  const zone = getCalendars()[0]?.timeZone;
  return zone ? { 'X-Time-Zone': zone } : {};
}

function clientHeaders() {
  return {
    'X-App-Version': Constants.expoConfig?.version ?? '0.0.0',
    'X-Platform': Platform.OS,
    'Accept-Language': currentLocale(),
    ...timeZone(),
  };
}

const JSON_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 60_000;

/**
 * fetch with a timeout, so a dead network can't hang a screen forever. Network failures and
 * timeouts become ApiError(0, 'network' | 'timeout') with a message the app can show.
 */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted) {
      throw new ApiError(0, 'timeout', t('errors.timeout'));
    }
    // The player sees "offline", but the real cause (e.g. a request that couldn't be built) belongs
    // in the Metro log.
    if (__DEV__) console.warn(`[api] ${init.method ?? 'GET'} ${url} failed:`, e);
    throw new ApiError(0, 'network', t('errors.offline'));
  } finally {
    clearTimeout(timer);
  }
}

/** true: new tokens saved. false: the refresh token was rejected. `banned`: the account was banned. */
type RefreshResult = boolean | { banned: string };
let refreshing: Promise<RefreshResult> | null = null;

/**
 * Resolves true when new tokens were saved, false when the server rejected the refresh token (400/401), and
 * `{ banned }` with the server's message when the account was banned (403 `banned`).
 * Throws on everything else (network errors, 5xx, a 429 on a shared IP, a 426 for an old build): none of
 * those say the session is over, so they never sign the user out.
 */
async function refreshTokens(): Promise<RefreshResult> {
  const tokens = getTokens();
  if (!tokens) return false;
  // Share one in-flight refresh between concurrent 401s.
  refreshing ??= (async () => {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/auth/refresh`,
        {
          method: 'POST',
          headers: { ...clientHeaders(), 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ refreshToken: tokens.refreshToken }),
        },
        JSON_TIMEOUT_MS,
      );
      if (res.status === 400 || res.status === 401) return false;
      if (!res.ok) {
        const err = await toApiError(res);
        if (err.status === 403 && err.code === 'banned') return { banned: err.message };
        throw err;
      }
      await saveTokens((await res.json()) as AuthTokens);
      return true;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

function buildUrl(path: string, query?: RequestOptions['query']) {
  const params = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `${API_BASE_URL}${path}${params ? `?${params}` : ''}`;
}

export async function request<T>(path: string, options: RequestOptions = {}, retried = false): Promise<T> {
  const { method = 'GET', body, form, query, anonymous, timeoutMs } = options;
  const headers: Record<string, string> = { ...clientHeaders(), Accept: 'application/json' };
  if (!form && body !== undefined) headers['Content-Type'] = 'application/json';
  const tokens = getTokens();
  if (!anonymous && tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;

  const res = await fetchWithTimeout(
    buildUrl(path, query),
    {
      method,
      headers,
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    },
    timeoutMs ?? (form ? UPLOAD_TIMEOUT_MS : JSON_TIMEOUT_MS),
  );

  if (res.status === 401 && !anonymous) {
    const refreshed = retried ? false : await refreshTokens();
    if (refreshed === true) return request<T>(path, options, true);
    await clearTokens();
    if (typeof refreshed === 'object') {
      onAuthFailure?.({ message: refreshed.banned });
      throw new ApiError(403, 'banned', refreshed.banned);
    }
    onAuthFailure?.();
    throw new ApiError(401, 'unauthorized', t('errors.sessionExpired'));
  }

  if (!res.ok) {
    const err = await toApiError(res);
    // Banned by moderation: every signed-in request now fails, so end the session instead of
    // leaving the player on screens that can't load.
    if (res.status === 403 && err.code === 'banned' && !anonymous) {
      await clearTokens();
      onAuthFailure?.({ message: err.message });
    }
    throw err;
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
