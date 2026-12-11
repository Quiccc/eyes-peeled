import { router } from 'expo-router';

import { api } from '@/api/endpoints';
import type { User } from '@/api/types';
import type { ActionSheetItem } from '@/components/action-sheet';
import { dialog } from '@/components/dialog';
import { reportedNow } from '@/features/safety/reported';
import { t } from '@/i18n';
import { displayName, errorMessage } from '@/lib/format';

/** Ask before unblocking; `onConfirm` does the unblock (e.g. a useUnblockUser() mutation). */
export function confirmUnblock(user: User, onConfirm: () => void) {
  dialog.alert(t('safety.unblockTitle', { name: displayName(user) }), t('safety.unblockBody'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('blocked.unblock'), onPress: onConfirm },
  ]);
}

/** A photo to report: the find's id, plus what the report screen shows at the top. */
export type ReportedPhoto = { submissionId: string; imageUrl: string; word: string };

/**
 * Open the report screen for a player, or for one of their photos when `photo` is given. The screen
 * shows what is reported at the top; `friend` decides whether "Cheating" is offered for the player
 * (only friends see a player's finds, and the server keeps cheating reports from friends only). After
 * sending, the thanks dialog offers to block the player too, unless `blocked`.
 */
export function startReport(user: User, opts: { friend: boolean; blocked?: boolean; photo?: ReportedPhoto }) {
  const { photo } = opts;
  router.push({
    pathname: '/report',
    params: {
      userId: user.id,
      name: displayName(user),
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
      ...(opts.friend ? { friend: '1' } : {}),
      // Already blocked: the thanks dialog doesn't offer to block them.
      ...(opts.blocked ? { blocked: '1' } : {}),
      ...(photo ? { submissionId: photo.submissionId, imageUrl: photo.imageUrl, word: photo.word } : {}),
    },
  });
}

/**
 * The player says the photo checker got their own photo wrong (accepted or rejected). The report screen
 * takes an optional note; it goes to the admin queue, and nothing changes in the game until someone looks.
 * Once sent, useDisputed(submissionId) (features/safety/reported.ts) is true.
 */
export function reportWrongResult(submissionId: string) {
  router.push({ pathname: '/report', params: { submissionId, wrong: '1' } });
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
 * The ⋯ menu for another player, the same everywhere they appear (feed card, their profile, a photo on
 * their profile, the friends list), always in this order:
 *   Report photo (when `photo` is given) · Report <name> · Remove friend (when `onRemoveFriend` is given) ·
 *   Block <name>, or Unblock <name> when `blocked`.
 * Report and block are required by App Store guideline 1.2 (user-generated content). `onBlocked` and
 * `onUnblocked` let the caller refresh lists so the player's content disappears or comes back at once.
 */
export function openPlayerMenu({
  user,
  friend,
  blocked,
  photo,
  onRemoveFriend,
  onBlocked,
  onUnblocked,
}: {
  user: User;
  friend: boolean;
  blocked?: boolean;
  photo?: ReportedPhoto;
  onRemoveFriend?: () => void;
  onBlocked?: () => void;
  onUnblocked?: () => void;
}) {
  const name = displayName(user);
  // Already reported (and not yet closed by an admin): say so instead of offering the same report again.
  const reported = reportedNow();
  const done = { icon: 'check', disabled: true, onPress: () => {} } as const;
  const items: ActionSheetItem[] = [];
  if (photo) {
    items.push(
      reported.submissionIds.includes(photo.submissionId)
        ? { label: t('safety.photoReported'), ...done }
        : { label: t('safety.reportPhoto'), icon: 'flag', destructive: true, onPress: () => startReport(user, { friend, blocked, photo }) },
    );
  }
  items.push(
    reported.userIds.includes(user.id)
      ? { label: t('safety.nameReported', { name }), ...done }
      : { label: t('safety.reportName', { name }), icon: 'flag', destructive: true, onPress: () => startReport(user, { friend, blocked }) },
  );
  if (onRemoveFriend) items.push({ label: t('user.removeFriend'), icon: 'person-remove', onPress: onRemoveFriend });
  items.push(
    blocked
      ? { label: t('safety.unblockName', { name }), icon: 'unblock', onPress: () => startUnblock(user, onUnblocked) }
      : { label: t('safety.blockName', { name }), icon: 'block', destructive: true, onPress: () => startBlock(user, onBlocked) },
  );
  dialog.menu({ title: name, items });
}
