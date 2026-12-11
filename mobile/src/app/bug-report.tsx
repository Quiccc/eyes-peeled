import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import type { PhotoFile } from '@/api/endpoints';
import { api } from '@/api/endpoints';
import { Button } from '@/components/button';
import { dialog } from '@/components/dialog';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FontFamily, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { describeDevice, deviceInfo, prepareScreenshot } from '@/features/bug-report/device-info';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/lib/format';
import { goBack } from '@/lib/navigation';

/** The server wants at least this many characters, and refuses more than the maximum (after cleaning). */
const DESCRIPTION_MIN = 10;
const DESCRIPTION_MAX = 2000;

/**
 * Report a bug in the app (Profile, Report a bug): what happened, an optional screenshot from the
 * gallery, and the app and device details, which are listed here so the player sees what is sent.
 */
export default function BugReportScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const device = useMemo(() => deviceInfo(), []);
  const [description, setDescription] = useState('');
  const [screenshot, setScreenshot] = useState<PhotoFile | null>(null);
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  const ready = description.trim().length >= DESCRIPTION_MIN;

  const pick = async () => {
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      const asset = result.canceled ? null : result.assets[0];
      if (asset) setScreenshot(await prepareScreenshot(asset));
    } catch (e) {
      dialog.alert(t('bugReport.screenshotFailed'), errorMessage(e));
    } finally {
      setPicking(false);
    }
  };

  const send = async () => {
    if (!ready) return;
    setSending(true);
    try {
      await api.reportBug({ description: description.trim(), ...device }, screenshot ?? undefined);
      goBack();
      dialog.alert(t('bugReport.thanksTitle'), t('bugReport.thanksBody'));
    } catch (e) {
      dialog.alert(t('bugReport.failed'), errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <ThemedView style={styles.flex}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <ThemedText themeColor="textSecondary">{t('bugReport.intro')}</ThemedText>

          <ThemedText type="smallBold" themeColor="textSecondary">
            {t('bugReport.descriptionLabel')}
          </ThemedText>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder={t('bugReport.descriptionPlaceholder')}
            placeholderTextColor={theme.textSecondary}
            maxLength={DESCRIPTION_MAX}
            multiline
            textAlignVertical="top"
            accessibilityLabel={t('bugReport.descriptionLabel')}
            style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
          />
          <ThemedText type="small" themeColor="textSecondary" style={styles.counter}>
            {description.length}/{DESCRIPTION_MAX}
          </ThemedText>

          <ThemedText type="smallBold" themeColor="textSecondary">
            {t('bugReport.screenshotLabel')}
          </ThemedText>
          {screenshot ? (
            <View style={styles.shotRow}>
              <Image
                source={screenshot.uri}
                style={[styles.shot, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}
                contentFit="cover"
                accessibilityLabel={t('bugReport.screenshotLabel')}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('bugReport.removeScreenshot')}
                onPress={() => setScreenshot(null)}
                style={({ pressed }) => [styles.remove, { borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}>
                <Icon name="trash" size={18} color={theme.text} />
                <ThemedText type="smallBold">{t('bugReport.removeScreenshot')}</ThemedText>
              </Pressable>
            </View>
          ) : (
            <Button
              title={t('bugReport.addScreenshot')}
              icon="photo"
              variant="secondary"
              loading={picking}
              onPress={() => void pick()}
            />
          )}

          <View style={[styles.device, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              {t('bugReport.deviceLabel')}
            </ThemedText>
            <ThemedText type="small">{describeDevice(device)}</ThemedText>
          </View>

          <Button title={t('bugReport.send')} icon="flag" disabled={!ready} loading={sending} onPress={() => void send()} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    padding: Spacing.four,
    gap: Spacing.three,
    alignSelf: 'center',
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  input: {
    minHeight: 160,
    borderRadius: Radius.md,
    borderWidth: 2,
    padding: Spacing.three,
    fontFamily: FontFamily,
    fontSize: 16,
  },
  counter: { alignSelf: 'flex-end', marginTop: -Spacing.two },
  shotRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  shot: {
    width: 96,
    height: 160,
    borderRadius: Radius.md,
    borderWidth: 2,
  },
  remove: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: 2,
  },
  device: {
    gap: Spacing.one,
    padding: Spacing.three,
    borderRadius: Radius.md,
    borderWidth: 2,
  },
});
