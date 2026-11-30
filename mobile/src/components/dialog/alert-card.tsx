import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Edge, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { DialogButton } from './dialog-store';

type Props = {
  title: string;
  message?: string;
  buttons: DialogButton[];
  onPress: (button: DialogButton) => void;
};

/**
 * A centred card: title, message, and the buttons stacked full width (long translations never
 * squeeze). The main action is on top in orange (red label when destructive); Cancel is last and quiet.
 */
export function AlertCard({ title, message, buttons, onPress }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const list = buttons.length ? buttons : [{ text: t('common.ok') }];
  const actions = list.filter((b) => b.style !== 'cancel');
  const cancel = list.filter((b) => b.style === 'cancel');
  const ordered = [...actions, ...cancel];

  return (
    <View
      accessibilityRole="alert"
      style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <ThemedText type="subtitle" accessibilityRole="header" style={styles.title}>
        {title}
      </ThemedText>
      {message ? (
        <ThemedText themeColor="textSecondary" style={styles.message}>
          {message}
        </ThemedText>
      ) : null}
      <View style={styles.buttons}>
        {ordered.map((b, i) => (
          <Button
            key={`${i}-${b.text}`}
            title={b.text}
            variant={variantFor(b, i, ordered.length)}
            onPress={() => onPress(b)}
          />
        ))}
      </View>
    </View>
  );
}

function variantFor(b: DialogButton, index: number, count: number) {
  if (b.style === 'destructive') return 'danger';
  // A lone button (OK, or a single Cancel) is the dialog's main action.
  if (b.style === 'cancel') return count === 1 ? 'primary' : 'ghost';
  return index === 0 ? 'primary' : 'secondary';
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 360,
    padding: Spacing.four,
    paddingBottom: Spacing.three,
    borderRadius: 28,
    borderWidth: 2,
    borderBottomWidth: Edge.card,
    gap: Spacing.two,
  },
  title: {
    textAlign: 'center',
  },
  message: {
    textAlign: 'center',
  },
  buttons: {
    marginTop: Spacing.three,
    gap: Spacing.two,
  },
});
