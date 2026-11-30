import { useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/endpoints';
import { invalidateSocial } from '@/api/queries';
import { dialog } from '@/components/dialog';
import { maybeAskForPush } from '@/features/notifications/push';
import type { UserProfile } from '@/api/types';
import { t } from '@/i18n';
import { errorMessage } from '@/lib/format';

/** Accept or decline an incoming friend request. */
export function useRespondFriendRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'accept' | 'decline' }) => api.respondFriendRequest(id, action),
    onSuccess: () => invalidateSocial(queryClient),
    onError: (e) => dialog.alert(t('errors.somethingWrong'), errorMessage(e)),
  });
}

/** Send a friend request (accepts theirs if they already asked). */
export function useSendFriendRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.sendFriendRequest(userId),
    onSuccess: () => {
      invalidateSocial(queryClient);
      // So they hear when it's accepted.
      void maybeAskForPush('friend');
    },
    onError: (e) => dialog.alert(t('friends.sendFailed'), errorMessage(e)),
  });
}

/** Remove a friend, or cancel a request you sent: the server treats both the same. */
export function useRemoveFriend() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.removeFriend(userId),
    onSuccess: () => invalidateSocial(queryClient),
    onError: (e) => dialog.alert(t('errors.somethingWrong'), errorMessage(e)),
  });
}

/** Unblock a player. Pair it with confirmUnblock() from the safety menu. */
export function useUnblockUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.unblockUser(userId),
    onSuccess: () => invalidateSocial(queryClient),
    onError: (e) => dialog.alert(t('safety.unblockFailed'), errorMessage(e)),
  });
}

/** The profile's main button: add, accept, cancel or remove, depending on the relationship. */
export function useFriendAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (p: UserProfile) => {
      switch (p.friendStatus) {
        case 'none':
          return api.sendFriendRequest(p.user.id);
        case 'incoming':
          return api.respondFriendRequest(p.requestId!, 'accept');
        case 'outgoing':
        case 'friends':
          return api.removeFriend(p.user.id);
      }
    },
    onSuccess: () => invalidateSocial(queryClient),
    onError: (e) => dialog.alert(t('errors.somethingWrong'), errorMessage(e)),
  });
}
