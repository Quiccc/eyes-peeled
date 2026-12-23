import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useColorScheme } from 'react-native';

import { initAds, setAdsEnabled } from '@/ads/ads';
import { AuthProvider, useAuth } from '@/auth/auth-provider';
import { AnimatedSplash } from '@/components/animated-splash';
import { DialogHost } from '@/components/dialog';
import { UnreachableScreen, UpdateRequiredScreen } from '@/components/launch-states';
import { ThemeTransitionOverlay } from '@/components/theme-transition';
import { usePushNotifications } from '@/features/notifications/use-push';
import { takePendingInvite } from '@/features/social/pending-invite';
import { loadLanguage } from '@/i18n/language';
import { loadAppearance } from '@/lib/appearance';
import { queryClient } from '@/lib/query-client';
import { hasSeenTutorial } from '@/lib/tutorial';
import { useUpdateRequired } from '@/lib/update-required';

SplashScreen.preventAutoHideAsync();
// Apply the saved Light/Dark/System and language choices before the launch screen fades (no flash of
// the wrong theme or language).
const appearanceReady = Promise.all([loadAppearance(), loadLanguage()]);

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
          <StatusBar style="auto" />
          <RootNavigator />
          <ThemeTransitionOverlay />
          <LaunchSplash />
          <DialogHost />
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

/**
 * The animated launch screen. It takes over from the native splash as soon as it renders, and fades out
 * once the saved appearance is applied and we know whether someone is signed in.
 */
function LaunchSplash() {
  const { status } = useAuth();
  const [appearanceLoaded, setAppearanceLoaded] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    void appearanceReady.finally(() => setAppearanceLoaded(true));
  }, []);

  if (done) return null;
  return <AnimatedSplash ready={status !== 'loading' && appearanceLoaded} onDone={() => setDone(true)} />;
}

function RootNavigator() {
  const { t } = useTranslation();
  const auth = useAuth();
  const { status, user } = auth;
  const updateRequired = useUpdateRequired();
  const signedIn = status === 'signedIn';
  const hasUsername = signedIn && !!user.username;
  const isPremium = signedIn && user.isPremium;
  const router = useRouter();
  usePushNotifications(hasUsername);

  // An invite link opened while signed out (or before picking a username) was sent to sign-in by the guards
  // below; open it once the player is in. Only after onboarding: a signed-in launch routes the link itself.
  const onboarding = useRef(false);
  const inOnboarding = status === 'signedOut' || (signedIn && !hasUsername);
  useEffect(() => {
    if (inOnboarding) onboarding.current = true;
    if (!hasUsername || !onboarding.current) return;
    onboarding.current = false;
    const username = takePendingInvite();
    if (username) router.push({ pathname: '/add/[username]', params: { username } });
  }, [inOnboarding, hasUsername, router]);

  // How to play opens by itself the first time someone is in the app on this device. It lands on top of an
  // invite opened at sign-up, which is waiting underneath when the cards close.
  const tutorialChecked = useRef(false);
  useEffect(() => {
    if (!hasUsername || tutorialChecked.current) return;
    tutorialChecked.current = true;
    hasSeenTutorial().then((seen) => {
      if (!seen) router.push('/how-to-play');
    });
  }, [hasUsername, router]);

  useEffect(() => {
    setAdsEnabled(!isPremium);
    // Ask for ad consent / tracking only once the user is in the app, not on the sign-in screen.
    // Premium users never see ads, so they never get the consent / tracking prompts either.
    if (hasUsername && !isPremium) initAds();
  }, [hasUsername, isPremium]);

  if (updateRequired) return <UpdateRequiredScreen />;
  if (status === 'loading') return null;
  if (auth.status === 'unreachable') return <UnreachableScreen message={auth.message} onRetry={() => void auth.retrySession()} />;

  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>

      <Stack.Protected guard={signedIn && !hasUsername}>
        <Stack.Screen name="choose-username" options={{ headerShown: false, gestureEnabled: false }} />
      </Stack.Protected>

      <Stack.Protected guard={hasUsername}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="hunt/[wordId]"
          options={{ presentation: 'fullScreenModal', headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen name="how-to-play" options={{ presentation: 'fullScreenModal', headerShown: false }} />
        <Stack.Screen name="user/[userId]" options={{ headerShown: false }} />
        <Stack.Screen name="add/[username]" options={{ headerShown: false }} />
        <Stack.Screen name="blocked" options={{ title: t('blocked.title') }} />
        <Stack.Screen name="language" options={{ title: t('language.title') }} />
        <Stack.Screen name="notifications" options={{ title: t('notifications.title') }} />
        <Stack.Screen name="premium" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="report" options={{ presentation: 'modal', title: t('safety.report') }} />
        <Stack.Screen name="bug-report" options={{ presentation: 'modal', title: t('bugReport.title') }} />
      </Stack.Protected>
    </Stack>
  );
}
