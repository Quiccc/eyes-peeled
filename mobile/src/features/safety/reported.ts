import type { MyReports } from '@/api/types';
import { useMyReports } from '@/api/queries';
import { queryClient, queryKeys } from '@/lib/query-client';

/**
 * What the player has already reported, from GET /reports/mine (cached under queryKeys.myReports). The ⋯
 * menu shows those as "Reported" instead of offering the same report again, and the hunt result hides
 * "Report wrong result" once sent. A report leaves the list when an admin closes it, and then the
 * player can report again (the server ignores repeats of an open report anyway).
 */

const EMPTY: MyReports = { submissionIds: [], userIds: [] };

/** After a report is sent: show it as reported at once, then check with the server. */
export function markReported(target: { submissionId?: string; userId?: string }) {
  queryClient.setQueryData<MyReports>(queryKeys.myReports, (old = EMPTY) =>
    target.submissionId
      ? { ...old, submissionIds: [...old.submissionIds, target.submissionId] }
      : target.userId
        ? { ...old, userIds: [...old.userIds, target.userId] }
        : old,
  );
  void queryClient.invalidateQueries({ queryKey: queryKeys.myReports });
}

/** For code outside render (the ⋯ menu): what the cache knows. Screens with a menu call useMyReports() to fill it. */
export function reportedNow(): MyReports {
  return queryClient.getQueryData<MyReports>(queryKeys.myReports) ?? EMPTY;
}

/** Whether the player already disputed (or reported) this photo. */
export function useDisputed(submissionId: string | undefined): boolean {
  const { data } = useMyReports();
  return !!submissionId && !!data?.submissionIds.includes(submissionId);
}
