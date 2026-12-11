import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import type { Difficulty, User } from '@/api/types';
import { ThemedText } from '@/components/themed-text';
import { difficultyColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const HUES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert'];

/** Stable per user, so the same person always gets the same color. */
export function hueFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return HUES[Math.abs(h) % HUES.length];
}

type Props = {
  /** Only what the avatar shows, so screens can pass a player they know just by id, name and picture. */
  user: Pick<User, 'id' | 'username' | 'displayName' | 'avatarUrl'>;
  size?: number;
  /**
   * A 4px ring for profile headers. true: orange on a soft-orange face (the signed-in user's own).
   * 'hue': the user's own color (another hunter's profile).
   */
  ring?: boolean | 'hue';
  /** A 4px ring in this exact color, e.g. a medal on the podium. Wins over `ring`. */
  ringColor?: string;
};

export function Avatar({ user, size = 40, ring, ringColor }: Props) {
  const theme = useTheme();
  const initial = (user.username ?? user.displayName ?? '?').charAt(0).toUpperCase();
  const dims = { width: size, height: size, borderRadius: size / 2 };
  const c = difficultyColors(theme, hueFor(user.id));
  const own = ring === true;
  const ringStyle = ringColor
    ? { borderWidth: 4, borderColor: ringColor }
    : ring
      ? { borderWidth: 4, borderColor: own ? theme.tint : c.main }
      : null;

  if (user.avatarUrl) {
    return (
      <Image
        // Uploaded pictures come as signed links that change every day; cache by the file, not the signature.
        source={{ uri: user.avatarUrl, cacheKey: user.avatarUrl.split('?')[0] }}
        recyclingKey={user.id}
        style={[dims, ringStyle]}
        contentFit="cover"
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View
      style={[styles.fallback, dims, ringStyle, { backgroundColor: own ? theme.backgroundSelected : c.bg }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden>
      <ThemedText
        style={{
          fontSize: size * 0.44,
          lineHeight: size * 0.6,
          fontWeight: 900,
          color: own ? theme.text : c.text,
        }}>
        {initial}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
