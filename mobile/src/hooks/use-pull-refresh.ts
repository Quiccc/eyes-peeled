import { useCallback, useState } from 'react';

/**
 * Pull-to-refresh state for a `RefreshControl`: `refreshing` is true only while a refresh the player
 * pulled for is running. Don't drive it with a query's `isRefetching`: queries also refetch when the app
 * returns to the foreground, and on iOS a spinner switched on and off during that transition can stay
 * stuck at the top of the list. Background refetches stay silent.
 *
 * Usage: `const pull = usePullRefresh(() => query.refetch());` then `<RefreshControl {...pull} />`.
 */
export function usePullRefresh(refresh: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    refresh()
      .catch(() => {})
      .finally(() => setRefreshing(false));
  }, [refresh]);
  return { refreshing, onRefresh };
}
