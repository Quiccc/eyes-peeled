import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/endpoints';
import type { FeedItem, ReactionKind, Reactions, UserProfile } from '@/api/types';
import { queryKeys } from '@/lib/query-client';

/** The reactions after the caller picks `kind`, or takes theirs back with null. */
export function applyReaction(r: Reactions, kind: ReactionKind | null): Reactions {
  const counts = { ...r.counts };
  if (r.mine) {
    const left = (counts[r.mine] ?? 1) - 1;
    if (left > 0) counts[r.mine] = left;
    else delete counts[r.mine];
  }
  if (kind) counts[kind] = (counts[kind] ?? 0) + 1;
  return { counts, mine: kind };
}

/** Write `reactions` onto the find wherever it's cached: the feed and any profile showing it. */
function patchFind(queryClient: QueryClient, submissionId: string, update: (r: Reactions) => Reactions) {
  const patch = (items: FeedItem[]) =>
    items.map((f) => (f.submissionId === submissionId ? { ...f, reactions: update(f.reactions) } : f));
  queryClient.setQueryData<FeedItem[]>(queryKeys.feed, (old) => old && patch(old));
  queryClient.setQueriesData<UserProfile>({ queryKey: queryKeys.usersAll }, (old) =>
    old && 'today' in old ? { ...old, today: patch(old.today) } : old,
  );
}

/**
 * React to a friend's find (or take the reaction back with kind null). The counts change at once;
 * the server's answer then replaces them, and a failure puts the old ones back.
 */
export function useSetReaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ submissionId, kind }: { submissionId: string; kind: ReactionKind | null; before: Reactions }) =>
      kind ? api.setReaction(submissionId, kind) : api.clearReaction(submissionId),
    onMutate: ({ submissionId, kind }) => patchFind(queryClient, submissionId, (r) => applyReaction(r, kind)),
    onSuccess: (reactions, { submissionId }) => patchFind(queryClient, submissionId, () => reactions),
    onError: (_e, { submissionId, before }) => patchFind(queryClient, submissionId, () => before),
  });
}
