import { useCameraPermissions } from 'expo-camera';
import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { showInterstitial } from '@/ads/ads';
import { useDaily } from '@/api/queries';
import type { Daily, DailyWord } from '@/api/types';
import { useAuth } from '@/auth/auth-provider';
import { Button } from '@/components/button';
import { SleepyClockArt } from '@/components/illustrations/hunt-art';
import { ThemedText } from '@/components/themed-text';
import { AiNotice } from '@/features/hunt/ai-notice';
import { CameraCapture } from '@/features/hunt/camera-capture';
import { CameraPermissionPrompt } from '@/features/hunt/camera-permission-prompt';
import { HuntActions, HuntLoading, HuntScreenShell, HuntStatus, huntStyles, HuntTopBar } from '@/features/hunt/hunt-layout';
import { HuntResult } from '@/features/hunt/hunt-result';
import { useHuntSession } from '@/features/hunt/use-hunt-session';
import { useStartHunt } from '@/features/hunt/use-start-hunt';
import { useShareFind } from '@/features/share/share-find-sheet';
import { fromSubmission } from '@/features/share/types';
import { useAiConsent } from '@/lib/ai-consent';
import { goBack } from '@/lib/navigation';

export default function HuntScreen() {
  const { t } = useTranslation();
  const { wordId } = useLocalSearchParams<{ wordId: string }>();
  const { data: daily } = useDaily();
  const word = daily?.words.find((w) => w.id === wordId);
  const close = goBack;

  if (!daily) return <HuntLoading />;

  if (!word) {
    return (
      <HuntScreenShell>
        <HuntTopBar />
        <HuntStatus>
          <SleepyClockArt />
          <ThemedText type="subtitle" style={huntStyles.centerText}>
            {t('hunt.expiredTitle')}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={huntStyles.centerText}>
            {t('hunt.expiredHint')}
          </ThemedText>
        </HuntStatus>
        <HuntActions>
          <Button title={t('hunt.backToToday')} onPress={close} />
        </HuntActions>
      </HuntScreenShell>
    );
  }

  // Keyed by word: "Next word" swaps in a fresh session even if the router reuses this screen.
  return <Hunt key={word.id} word={word} daily={daily} onClose={close} />;
}

function Hunt({ word, daily, onClose }: { word: DailyWord; daily: Daily; onClose: () => void }) {
  const { user } = useAuth();
  const aiConsent = useAiConsent(user?.id ?? '');
  const [permission, requestPermission] = useCameraPermissions();
  const session = useHuntSession(word);
  const { share, sheet: shareSheet } = useShareFind();
  const { startHunt } = useStartHunt();
  const [finishing, setFinishing] = useState(false);

  // Leaving after a find: an ad on the way back to Today. ("Next word" gets its ad from startHunt.)
  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    try {
      await showInterstitial();
    } finally {
      setFinishing(false);
    }
    onClose();
  };

  const { phase } = session;
  if (phase.kind === 'camera') {
    if (!permission || aiConsent.agreed === null) return <HuntLoading />;
    // Before the camera, so no photo can be taken, let alone sent, without it.
    if (!aiConsent.agreed) return <AiNotice word={word} onAgree={aiConsent.agree} onClose={onClose} />;
    if (!permission.granted) {
      return (
        <CameraPermissionPrompt word={word} permission={permission} requestPermission={requestPermission} onClose={onClose} />
      );
    }
    return (
      <CameraCapture
        word={word}
        cameraRef={session.cameraRef}
        ready={session.cameraReady}
        onReady={session.onCameraReady}
        onError={session.onCameraError}
        onCapture={session.capture}
        onClose={onClose}
      />
    );
  }

  return (
    <>
      <HuntResult
        word={word}
        daily={daily}
        phase={phase}
        retrying={session.retrying}
        onRetry={session.retry}
        onClose={onClose}
        onFinish={() => void finish()}
        finishing={finishing}
        onNext={(next) => startHunt(next, { replace: true })}
        onShare={(submission, previewUri) => share(fromSubmission(word, submission, previewUri))}
      />
      {shareSheet}
    </>
  );
}
