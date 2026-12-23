import { useTranslation } from 'react-i18next';
import { Linking, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ScreenState } from '@/components/empty-state';
import { ThemedView } from '@/components/themed-view';
import { STORE_URL } from '@/constants/links';

/** Takes over the whole app when the server no longer accepts this build (426 upgrade_required). */
export function UpdateRequiredScreen() {
  const { t } = useTranslation();
  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <ScreenState
          icon="retry"
          title={t('update.title')}
          hint={t('update.body')}
          action={STORE_URL ? <Button title={t('update.button')} onPress={() => void Linking.openURL(STORE_URL!)} /> : undefined}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

/** Shown at launch when someone is signed in but the server can't be reached: they stay signed in. */
export function UnreachableScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <ScreenState
          icon="retry"
          title={t('errors.somethingWrong')}
          hint={message}
          action={<Button title={t('common.tryAgain')} onPress={onRetry} />}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
