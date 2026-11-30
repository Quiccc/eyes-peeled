
import { api } from '@/api/endpoints';
import type { ReportReason, User } from '@/api/types';
import { dialog } from '@/components/dialog';
import { t } from '@/i18n';
import { displayName, errorMessage } from '@/lib/format';

/** Ask before unblocking; `onConfirm` does the unblock (e.g. a useUnblockUser() mutation). */
export function confirmUnblock(user: User, onConfirm: () => void) {
  dialog.alert(t('safety.unblockTitle', { name: displayName(user) }), t('safety.unblockBody'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('blocked.unblock'), onPress: onConfirm },
  ]);
}

/** Ask why, then report the user (or one of their photos). */
export function startReport(user: User, submissionId?: string) {
  const report = (reason: ReportReason) =>
    api
      .report({ submissionId, userId: user.id, reason })
      .then(() => dialog.alert(t('safety.reportThanksTitle'), t('safety.reportThanksBody')))
      .catch((e) => dialog.alert(t('safety.reportFailed'), errorMessage(e)));

  dialog.menu({
    title: t('safety.reportWhy'),
    items: [
      { label: t('safety.reasonInappropriate'), icon: 'eye-off', onPress: () => report('inappropriate') },
      { label: t('safety.reasonCheating'), icon: 'warning', onPress: () => report('cheating') },
    ],
  });
}

/**
 * The player says the photo checker got their own photo wrong (accepted or rejected). It goes to the
 * admin reports queue; nothing changes in the game until someone looks. `onReported` runs once it's sent.
 */
export function reportWrongResult(submissionId: string, onReported?: () => void) {
  dialog.alert(t('safety.wrongResultTitle'), t('safety.wrongResultBody'), [
    { text: t('common.cancel'), style: 'cancel' },
    {
      text: t('safety.report'),
      onPress: () =>
        api
          .report({ submissionId, reason: 'wrong_result' })
          .then(() => {
            onReported?.();
            dialog.alert(t('safety.reportThanksTitle'), t('safety.reportThanksBody'));
          })
          .catch((e) => dialog.alert(t('safety.reportFailed'), errorMessage(e))),
    },
  ]);
}

/** Ask before blocking, then block; `onBlocked` lets the caller refresh lists. */
export function startBlock(user: User, onBlocked?: () => void) {
  dialog.alert(t('safety.blockTitle', { name: displayName(user) }), t('safety.blockBody'), [
    { text: t('common.cancel'), style: 'cancel' },
    {
      text: t('safety.block'),
      style: 'destructive',
      onPress: () =>
        api
          .blockUser(user.id)
          .then(() => onBlocked?.())
          .catch((e) => dialog.alert(t('safety.blockFailed'), errorMessage(e))),
    },
  ]);
}

/** Ask before unblocking, then unblock; `onUnblocked` lets the caller refresh lists. */
export function startUnblock(user: User, onUnblocked?: () => void) {
  confirmUnblock(user, () =>
    api
      .unblockUser(user.id)
      .then(() => onUnblocked?.())
      .catch((e) => dialog.alert(t('safety.unblockFailed'), errorMessage(e))),
  );
}

/**
 * Report / block actions required by App Store guideline 1.2 (user-generated content).
 * `onBlocked` lets the caller refresh lists so the blocked user's content disappears immediately.
 * For a user already blocked (`blocked`), the menu offers Unblock instead, then calls `onUnblocked`.
 */
export function openSafetyMenu({
  user,
  submissionId,
  blocked,
  onBlocked,
  onUnblocked,
}: {
  user: User;
  submissionId?: string;
  blocked?: boolean;
  onBlocked?: () => void;
  onUnblocked?: () => void;
}) {
  dialog.menu({
    title: displayName(user),
    items: [
      {
        label: submissionId ? t('safety.reportPhoto') : t('safety.reportUser'),
        icon: 'flag',
        destructive: true,
        onPress: () => startReport(user, submissionId),
      },
      blocked
        ? { label: t('safety.unblockUser'), icon: 'unblock', onPress: () => startUnblock(user, onUnblocked) }
        : { label: t('safety.blockUser'), icon: 'block', destructive: true, onPress: () => startBlock(user, onBlocked) },
    ],
  });
}
