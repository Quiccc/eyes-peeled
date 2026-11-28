import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';

/** Small uppercase heading above a group of cards ("ACCOUNT", "REQUESTS · 1"). */
export function SectionLabel({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return (
    <ThemedText type="smallBold" themeColor="textSecondary" style={[styles.label, style]} accessibilityRole="header">
      {children}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  label: {
    letterSpacing: 1,
  },
});
