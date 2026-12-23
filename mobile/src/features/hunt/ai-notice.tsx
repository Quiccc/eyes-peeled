import * as WebBrowser from 'expo-web-browser';
import { useTranslation } from 'react-i18next';

import type { DailyWord } from '@/api/types';
import { Button } from '@/components/button';
import { LookoutMascot } from '@/components/illustrations/hunt-art';
import { ThemedText } from '@/components/themed-text';
import { PRIVACY_URL } from '@/constants/links';
import { HuntActions, HuntScreenShell, HuntStatus, huntStyles, HuntTopBar } from '@/features/hunt/hunt-layout';

type Props = { word: DailyWord; onAgree: () => void; onClose: () => void };

/** Asks, before the first photo, for permission to send photos to a third-party AI (see lib/ai-consent.ts). */
export function AiNotice({ word, onAgree, onClose }: Props) {
  const { t } = useTranslation();
  return (
    <HuntScreenShell>
      <HuntTopBar word={word} />
      <HuntStatus>
        <LookoutMascot width={160} />
        <ThemedText type="subtitle" style={huntStyles.centerText}>
          {t('aiNotice.title')}
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={huntStyles.centerText}>
          {t('aiNotice.body')}
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={huntStyles.centerText}>
          {t('aiNotice.limits')}
        </ThemedText>
        <Button title={t('aiNotice.privacy')} variant="ghost" size="small" onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL)} />
      </HuntStatus>
      <HuntActions>
        <Button title={t('aiNotice.agree')} onPress={onAgree} />
        <Button title={t('common.notNow')} variant="ghost" onPress={onClose} />
      </HuntActions>
    </HuntScreenShell>
  );
}
