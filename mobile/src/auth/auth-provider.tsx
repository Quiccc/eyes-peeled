import { useQueryClient } from '@tanstack/react-query';
import { createContext, use, useCallback, useEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { setAuthFailureListener } from '@/api/client';
import { api, USE_MOCK_API } from '@/api/endpoints';
import { dialog } from '@/components/dialog';
import type { AuthProvider as Provider, User } from '@/api/types';
import { unregisterForPush } from '@/features/notifications/push';
import { initPurchases, resetPurchases } from '@/purchases/purchases';

import {
  getAppleAuthorizationCode,
  getAppleCredential,
  getGoogleCredential,
  signOutOfProviders,
} from './social-sign-in';
import { clearTokens, loadSignInProvider, loadTokens, saveSignInProvider, saveTokens } from './token-store';

let bannedAlertAt = 0;

/** Dev only: sign in to a local server as this test user, skipping Apple/Google. Never set it in release builds. */
export const DEV_LOGIN = __DEV__ ? process.env.EXPO_PUBLIC_DEV_LOGIN?.trim() || null : null;

/** Minimum time between foreground refreshes of the signed-in user (matches the queries' staleTime). */
const FOREGROUND_REFRESH_MS = 30_000;

type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'signedOut'; user: null }
  | { status: 'signedIn'; user: User };

type AuthContextValue = AuthState & {
  signIn(provider: Provider): Promise<void>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  setUsername(username: string): Promise<void>;
  /** Replace the signed-in user with a fresh copy from the server (e.g. after a purchase). */
  updateUser(user: User): void;
  /** Reload the signed-in user from the server. Failures keep the current user. */
  refreshUser(): Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({ status: 'loading', user: null });

  const signedInUserId = state.status === 'signedIn' ? state.user.id : null;
  // The private billing id, never the public user id (security-report.md F35).
  const billingId = state.status === 'signedIn' ? (state.user.billingId ?? null) : null;
  useEffect(() => {
    if (billingId) void initPurchases(billingId);
  }, [billingId]);

  const resetLocal = async () => {
    await resetPurchases();
    await clearTokens();
    queryClient.clear();
    setState({ status: 'signedOut', user: null });
  };

  useEffect(() => {
    setAuthFailureListener((banned) => {
      queryClient.clear();
      setState({ status: 'signedOut', user: null });
      // Several requests fail at once when a ban lands: tell the player once.
      if (banned && Date.now() - bannedAlertAt > 5_000) {
        bannedAlertAt = Date.now();
        dialog.alert(banned.message);
      }
    });
    (async () => {
      const tokens = await loadTokens();
      if (!tokens) {
        setState({ status: 'signedOut', user: null });
        return;
      }
      try {
        const user = await api.getMe();
        setState({ status: 'signedIn', user });
      } catch {
        // Expired session (401 already cleared tokens) or offline — require sign-in.
        setState({ status: 'signedOut', user: null });
      }
    })();
    return () => setAuthFailureListener(null);
  }, [queryClient]);

  const refreshUser = useCallback(async () => {
    try {
      const user = await api.getMe();
      setState((s) => (s.status === 'signedIn' && s.user.id === user.id ? { status: 'signedIn', user } : s));
    } catch {
      // Offline: keep the current user. A 401 signs out through the auth failure listener.
    }
  }, []);

  // The user (and with it `isPremium`) is loaded once at launch. Refresh it when the app comes back to
  // the foreground so a refund, a purchase on another device or a server-side change shows up
  // without a cold start.
  useEffect(() => {
    if (!signedInUserId) return;
    let lastFetch = Date.now();
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active' || Date.now() - lastFetch < FOREGROUND_REFRESH_MS) return;
      lastFetch = Date.now();
      void refreshUser();
    });
    return () => sub.remove();
  }, [signedInUserId, refreshUser]);

  const value: AuthContextValue = {
    ...state,
    async signIn(provider) {
      // In mock mode skip the native SDKs so the app runs without OAuth credentials.
      // DEV_LOGIN does the same against a local server started with AUTH_DEV_LOGIN=true.
      const credential = USE_MOCK_API
        ? { provider, idToken: 'mock' }
        : DEV_LOGIN
          ? { provider, idToken: `dev:${DEV_LOGIN}` }
          : provider === 'apple'
          ? await getAppleCredential()
          : await getGoogleCredential();
      const res = await api.signIn(credential);
      await saveTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken });
      await saveSignInProvider(provider);
      setState({ status: 'signedIn', user: res.user });
    },
    async signOut() {
      // Before the session ends: removing the device needs the access token.
      await unregisterForPush();
      try {
        await api.signOut();
      } catch {
        // best effort — local sign-out still happens
      }
      await signOutOfProviders();
      await resetLocal();
    },
    async deleteAccount() {
      // Apple requires revoking our Sign in with Apple token on deletion; that needs a fresh code.
      // Cancelling the Apple sheet throws SignInCancelled and the account is kept.
      const appleSignIn = !USE_MOCK_API && !DEV_LOGIN && (await loadSignInProvider()) === 'apple';
      const appleAuthorizationCode = appleSignIn ? await getAppleAuthorizationCode() : undefined;
      await api.deleteMe(appleAuthorizationCode ? { appleAuthorizationCode } : undefined);
      await signOutOfProviders();
      await resetLocal();
    },
    async setUsername(username) {
      const user = await api.updateMe({ username });
      setState({ status: 'signedIn', user });
    },
    updateUser(user) {
      setState({ status: 'signedIn', user });
    },
    refreshUser,
  };

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth() {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
