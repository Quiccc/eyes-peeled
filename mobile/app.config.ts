import type { ConfigContext, ExpoConfig } from 'expo/config';

// Static config lives in app.json; this file only adds what depends on env vars.
export default ({ config }: ConfigContext): ExpoConfig => {
  const plugins = [...(config.plugins ?? [])];

  // Google sign-in needs a URL scheme made from the iOS client id
  // ("123-abc.apps.googleusercontent.com" -> "com.googleusercontent.apps.123-abc").
  // Without an id the plugin is left out: Apple rejects builds with a malformed
  // scheme (ITMS-90158), and the app hides the Google button anyway.
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  if (iosClientId) {
    const iosUrlScheme = iosClientId.split('.').reverse().join('.');
    plugins.push(['@react-native-google-signin/google-signin', { iosUrlScheme }]);
  }

  // Push notifications. The small Android icon must be white on transparent, and fill its frame (the launcher's
  // monochrome layer is padded for adaptive icons and shows up as a dot).
  plugins.push([
    'expo-notifications',
    { icon: './assets/images/notification-icon.png', color: '#FF8A00', defaultChannel: 'social' },
  ]);

  // Android push goes through Firebase Cloud Messaging, which needs the app's google-services.json
  // (Firebase console > Project settings > Your apps). It's kept out of git: set GOOGLE_SERVICES_JSON to its path
  // (in .env.local for local builds, as an EAS file env var for cloud builds).
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON?.trim();
  const android = googleServicesFile ? { ...config.android, googleServicesFile } : config.android;

  return { ...config, android, plugins } as ExpoConfig;
};
