import { Image } from 'expo-image';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { Daily, DailyWord, Submission } from '@/api/types';
import { useAuth } from '@/auth/auth-provider';
import { Button } from '@/components/button';
import { Countdown } from '@/components/countdown';
import { FlameIcon, NextIcon, ShareIcon } from '@/components/hunt-icons';
import { DizzyBadge, LookoutMascot, PuzzledBadge, ThumbsUpBadge } from '@/components/illustrations/hunt-art';
import { HuntCameraIcon } from '@/components/tab-icons';
import { ThemedText } from '@/components/themed-text';
import {
  HuntActions,
  HuntScreenShell,
  HuntStatus,
  huntStyles,
  HuntTopBar,
  PhotoFrame,
  ScanBand,
} from '@/features/hunt/hunt-layout';
import { ScoreCard } from '@/features/hunt/score-card';
import { maybeAskForPush } from '@/features/notifications/push';
import { useDisputed } from '@/features/safety/reported';
import { reportWrongResult } from '@/features/safety/safety-menu';
import type { HuntPhase } from '@/features/hunt/use-hunt-session';
import { useTheme } from '@/hooks/use-theme';
import { useFormat } from '@/lib/format';

type Props = {
  word: DailyWord;
  daily: Daily;
  phase: Exclude<HuntPhase, { kind: 'camera' }>;
  retrying: boolean;
  onRetry: () => void;
  onClose: () => void;
  /** "Done" after a valid find: back to Today, with an ad on the way. */
  onFinish: () => void;
  /** The ad before leaving a find is showing: the Done button spins. */
  finishing: boolean;
  /** Hunt the next word still to find (after a valid find). */
  onNext: (word: DailyWord) => void;
  /** Share a valid find; omitted when there's no photo to share. */
  onShare: (submission: Submission, previewUri: string) => void;
};

/** The photo with its verdict: checking, a valid find (score card), a miss, or an upload failure. */
export function HuntResult({ word, daily, phase, retrying, onRetry, onClose, onFinish, finishing, onNext, onShare }: Props) {
  const fmt = useFormat();
  const { t } = useTranslation();
  const theme = useTheme();
  const { user } = useAuth();
  const previewUri = phase.previewUri;
  const submission = phase.kind === 'result' ? phase.submission : null;
  const valid = submission?.status === 'valid';
  const rejected = submission !== null && !valid;
  const failed = phase.kind === 'error';
  const checking = phase.kind === 'analyzing';
  // Which rejected photo was reported, so the link goes away for it (and comes back for the next try).
  const disputed = useDisputed(submission?.id);

  // A find is a good moment to offer notifications (after the celebration has played).
  useEffect(() => {
    if (!valid) return;
    const timer = setTimeout(() => void maybeAskForPush('find'), 2500);
    return () => clearTimeout(timer);
  }, [valid]);
  const frameColor = valid ? theme.success : rejected || failed ? theme.hard : theme.border;

  // This word was just found, so "next" is any other word still open; none left means today is done.
  const next = daily.words.find((w) => w.id !== word.id && w.status !== 'found') ?? null;

  const badge = valid ? <ThumbsUpBadge /> : rejected ? <PuzzledBadge /> : failed ? <DizzyBadge /> : null;

  return (
    <HuntScreenShell>
      <HuntTopBar word={word} />

      <PhotoFrame borderColor={frameColor} badge={badge} overlay={checking ? <ScanBand /> : null}>
        {previewUri ? (
          <Image source={previewUri} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel={t('hunt.yourPhoto')} />
        ) : (
          <HuntCameraIcon size={64} />
        )}
      </PhotoFrame>

      {checking && (
        <>
          <HuntStatus>
            <LookoutMascot width={120} />
            <ThemedText type="subtitle" style={huntStyles.centerText} accessibilityRole="text" accessibilityLiveRegion="polite">
              {t('hunt.looking', { word: word.word })}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={huntStyles.centerText}>
              {t('hunt.hangTight')}
            </ThemedText>
          </HuntStatus>
          <HuntActions>
            <Button title={t('hunt.checkBackLater')} variant="ghost" onPress={onClose} />
            <ThemedText type="small" themeColor="textSecondary" style={huntStyles.caption}>
              {t('hunt.keepChecking')}
            </ThemedText>
          </HuntActions>
        </>
      )}

      {submission && valid && (
        <>
          <HuntStatus>
            <ScoreCard
              title={next ? t('hunt.niceFind') : t('hunt.allDone', { count: daily.words.length })}
              points={submission.points}
              comboPoints={submission.comboPoints}
              rank={submission.rank}
              footer={
                next ? null : (
                  <View style={styles.footer}>
                    <FlameIcon size={16} />
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('hunt.newWordsIn')}{' '}
                    </ThemedText>
                    <Countdown target={daily.nextResetAt} type="small" themeColor="textSecondary" style={styles.tabular} />
                  </View>
                )
              }
            />
          </HuntStatus>
          <HuntActions>
            {next ? (
              <>
                <Button
                  title={t('hunt.nextWord', { word: fmt.displayWord(next.word) })}
                  iconNode={<NextIcon />}
                  iconAfter
                  onPress={() => onNext(next)}
                />
                {previewUri ? (
                  <Button
                    title={t('share.share')}
                    variant="secondary"
                    iconNode={<ShareIcon />}
                    onPress={() => onShare(submission, previewUri)}
                  />
                ) : null}
                <Button title={t('common.done')} variant="ghost" loading={finishing} onPress={onFinish} />
              </>
            ) : (
              <>
                {previewUri ? (
                  <Button
                    title={t('share.shareYourFind')}
                    variant="secondary"
                    iconNode={<ShareIcon />}
                    onPress={() => onShare(submission, previewUri)}
                  />
                ) : null}
                <Button title={t('common.done')} loading={finishing} onPress={onFinish} />
              </>
            )}
          </HuntActions>
        </>
      )}

      {(rejected || failed) && (
        <>
          <HuntStatus>
            <ThemedText type="title" style={[huntStyles.centerText, { color: theme.dangerText }]}>
              {failed ? t('hunt.uploadFailedTitle') : t('hunt.notQuite')}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={huntStyles.centerText}>
              {phase.kind === 'error'
                ? phase.message
                : (submission?.message ?? t('hunt.notSpotted', { word: word.word }))}
            </ThemedText>
          </HuntStatus>
          <HuntActions>
            <Button title={t('common.tryAgain')} iconNode={<HuntCameraIcon size={20} />} loading={retrying} onPress={onRetry} />
            {user?.isPremium ? null : (
              <ThemedText type="small" themeColor="textSecondary" style={huntStyles.caption}>
                {t('hunt.adFirst')}
              </ThemedText>
            )}
            <Button title={t('hunt.giveUp')} variant="ghost" onPress={onClose} />
            {rejected && submission && !disputed && (
              <Button
                title={t('hunt.wrongResult')}
                variant="ghost"
                size="small"
                onPress={() => reportWrongResult(submission.id)}
              />
            )}
          </HuntActions>
        </>
      )}
    </HuntScreenShell>
  );
}

const styles = StyleSheet.create({
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
