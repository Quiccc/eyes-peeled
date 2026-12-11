import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { api } from '@/api/endpoints';
import { invalidateSocial } from '@/api/queries';
import type { ReportReason } from '@/api/types';
import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { dialog } from '@/components/dialog';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FontFamily, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { markReported } from '@/features/safety/reported';
import { useTheme } from '@/hooks/use-theme';
import { tap } from '@/lib/haptics';
import { errorMessage, useFormat } from '@/lib/format';
import { goBack } from '@/lib/navigation';

/** The server refuses longer notes (after cleaning); the field stops here. */
const NOTE_MAX = 500;

type Params = {
  submissionId?: string;
  userId?: string;
  /** The player's display name, for the title and the header card. */
  name?: string;
  /** Their profile picture: offered as a reason, and shown in the header card. */
  avatarUrl?: string;
  /** '1' when they're a friend: only friends see a player's finds, so only friends can report cheating. */
  friend?: string;
  /** The reported photo and its word, shown in the header card. */
  imageUrl?: string;
  word?: string;
  /** '1' when they're already blocked: the thanks dialog doesn't offer to block them. */
  blocked?: string;
  /** '1' for a wrong-result report on your own photo (no reason to pick). */
  wrong?: string;
};

/**
 * Report a photo or a player, or dispute the checker's result on your own photo. Opened by
 * features/safety/safety-menu.ts (startReport, reportWrongResult). A card at the top shows what is
 * being reported.
 */
export default function ReportScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<Params>();
  const wrong = params.wrong === '1';
  const aboutPhoto = !!params.submissionId;
  const name = params.name ?? t('common.player');
  const title = wrong ? t('safety.reportWrongResult') : aboutPhoto ? t('safety.reportPhoto') : t('safety.reportName', { name });

  const reasons: { value: ReportReason; label: string }[] = aboutPhoto
    ? [
        { value: 'inappropriate', label: t('safety.reasonInappropriate') },
        { value: 'cheating', label: t('safety.reasonCheating') },
        { value: 'spam', label: t('safety.reasonSpam') },
        { value: 'other', label: t('safety.reasonOther') },
      ]
    : [
        ...(params.avatarUrl ? [{ value: 'offensive_picture' as const, label: t('safety.reasonOffensivePicture') }] : []),
        { value: 'offensive_name', label: t('safety.reasonOffensiveName') },
        // Only friends see a player's finds; the server ignores cheating reports from anyone else.
        ...(params.friend === '1' ? [{ value: 'cheating' as const, label: t('safety.reasonCheating') }] : []),
        { value: 'spam', label: t('safety.reasonSpam') },
        { value: 'other', label: t('safety.reasonOther') },
      ];

  const [reason, setReason] = useState<ReportReason | null>(wrong ? 'wrong_result' : null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const block = async (userId: string) => {
    try {
      await api.blockUser(userId);
      invalidateSocial(queryClient);
    } catch (e) {
      dialog.alert(t('safety.blockFailed'), errorMessage(e));
    }
  };

  const send = async () => {
    if (!reason) return;
    setSending(true);
    try {
      await api.report({
        // A photo report names the photo only: the server knows whose it is.
        submissionId: params.submissionId,
        userId: aboutPhoto ? undefined : params.userId,
        reason,
        note: note.trim() || undefined,
      });
      markReported({ submissionId: params.submissionId, userId: aboutPhoto ? undefined : params.userId });
      goBack();
      const blockable = !wrong && params.userId && params.blocked !== '1' ? params.userId : null;
      if (blockable) {
        // Someone reporting a player usually wants them gone now, not after a moderator looks.
        const body = [t('safety.reportThanksBody'), t('safety.reportThanksBlock', { name })].join('\n\n');
        dialog.alert(t('safety.reportThanksTitle'), body, [
          { text: t('common.done'), style: 'cancel' },
          { text: t('safety.blockName', { name }), style: 'destructive', onPress: () => void block(blockable) },
        ]);
      } else {
        dialog.alert(t('safety.reportThanksTitle'), t('safety.reportThanksBody'));
      }
    } catch (e) {
      dialog.alert(t('safety.reportFailed'), errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <ThemedView style={styles.flex}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <Stack.Screen options={{ title }} />
          {!wrong && (params.userId || aboutPhoto) ? (
            <View style={[styles.target, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
              {aboutPhoto && params.imageUrl ? (
                <Image
                  source={params.imageUrl}
                  style={[styles.thumb, { backgroundColor: theme.backgroundSelected }]}
                  contentFit="cover"
                  accessibilityIgnoresInvertColors
                />
              ) : params.userId ? (
                <Avatar user={{ id: params.userId, username: name, displayName: null, avatarUrl: params.avatarUrl ?? null }} size={48} />
              ) : null}
              <View style={styles.targetText}>
                <ThemedText type="smallBold" numberOfLines={1}>
                  {aboutPhoto && params.word ? fmt.displayWord(params.word) : name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {aboutPhoto
                    ? t('safety.reportPhotoBy', { name })
                    : params.friend === '1'
                      ? t('safety.reportPlayerHintFriend', { name })
                      : t('safety.reportPlayerHint', { name })}
                </ThemedText>
              </View>
            </View>
          ) : null}
          {wrong ? (
            <>
              <ThemedText type="subtitle">{t('safety.wrongResultTitle')}</ThemedText>
              <ThemedText themeColor="textSecondary">{t('safety.wrongResultBody')}</ThemedText>
            </>
          ) : (
            <>
              <ThemedText type="smallBold" themeColor="textSecondary">
                {t('safety.reportWhy')}
              </ThemedText>
              <View
                accessibilityRole="radiogroup"
                style={[styles.group, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
                {reasons.map((r, i) => {
                  const selected = r.value === reason;
                  return (
                    <Pressable
                      key={r.value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => {
                        tap();
                        setReason(r.value);
                      }}
                      style={({ pressed }) => [
                        styles.row,
                        i > 0 && { borderTopWidth: 2, borderTopColor: theme.border },
                        pressed && { backgroundColor: theme.backgroundSelected },
                      ]}>
                      <ThemedText style={styles.rowText}>{r.label}</ThemedText>
                      {selected ? <Icon name="check" size={20} color={theme.text} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          <ThemedText type="smallBold" themeColor="textSecondary">
            {t('safety.noteLabel')}
          </ThemedText>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder={t('safety.notePlaceholder')}
            placeholderTextColor={theme.textSecondary}
            maxLength={NOTE_MAX}
            multiline
            textAlignVertical="top"
            accessibilityLabel={t('safety.noteLabel')}
            style={[styles.note, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
          />
          <ThemedText type="small" themeColor="textSecondary" style={styles.counter}>
            {note.length}/{NOTE_MAX}
          </ThemedText>

          <Button title={t('safety.send')} icon="flag" disabled={!reason} loading={sending} onPress={() => void send()} />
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
  target: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 2,
  },
  thumb: {
    width: 64,
    height: 48,
    borderRadius: Radius.md,
  },
  targetText: { flex: 1, gap: 2 },
  group: {
    borderRadius: Radius.lg,
    borderWidth: 2,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    minHeight: 52,
  },
  rowText: { flex: 1 },
  note: {
    minHeight: 120,
    borderRadius: Radius.md,
    borderWidth: 2,
    padding: Spacing.three,
    fontFamily: FontFamily,
    fontSize: 16,
  },
  counter: { alignSelf: 'flex-end', marginTop: -Spacing.two },
});
