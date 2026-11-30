import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Edge, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tap } from '@/lib/haptics';

export type ActionSheetItem = {
  label: string;
  icon: IconName;
  /** Red label and icon for actions that cut someone off (block, report, remove). */
  destructive?: boolean;
  onPress: () => void;
};

type Props = {
  /** Shown over the options and read out as the menu's name. */
  title: string;
  items: ActionSheetItem[];
  onSelect: (item: ActionSheetItem) => void;
  onCancel: () => void;
};

/**
 * A chunky bottom sheet of actions with a Cancel button. Only the panel: `DialogHost` puts it over the
 * dimmed screen (open one with `dialog.menu` from `@/components/dialog`).
 */
export function ActionSheetPanel({ title, items, onSelect, onCancel }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      accessibilityRole="menu"
      accessibilityLabel={title}
      style={[
        styles.sheet,
        {
          marginBottom: Math.max(insets.bottom, Spacing.two),
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
        },
      ]}>
      <View style={[styles.grabber, { backgroundColor: theme.border }]} />
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.title} numberOfLines={2}>
        {title}
      </ThemedText>
      {items.map((item) => {
        const color = item.destructive ? theme.dangerText : theme.text;
        return (
          <Pressable
            key={item.label}
            accessibilityRole="menuitem"
            onPress={() => {
              tap();
              onSelect(item);
            }}
            style={({ pressed }) => [styles.item, pressed && { backgroundColor: theme.backgroundSelected }]}>
            <Icon name={item.icon} size={22} color={color} />
            <ThemedText style={[styles.label, { color }]}>{item.label}</ThemedText>
          </Pressable>
        );
      })}
      <Button title={t('common.cancel')} variant="secondary" onPress={onCancel} style={styles.cancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    maxWidth: MaxContentWidth,
    padding: Spacing.two,
    borderRadius: 28,
    borderWidth: 2,
    borderBottomWidth: Edge.card,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    marginTop: Spacing.one,
    marginBottom: Spacing.two,
  },
  title: {
    textAlign: 'center',
    paddingHorizontal: Spacing.three,
    marginBottom: Spacing.one,
  },
  item: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 4,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.md,
  },
  label: {
    flexShrink: 1,
    fontWeight: 900,
  },
  cancel: {
    marginTop: Spacing.two,
  },
});
