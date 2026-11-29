import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { EmptyState, ScreenState } from '@/components/empty-state';
import { useFormat } from '@/lib/format';

type QueryLike<T> = {
  data: T | undefined;
  isPending: boolean;
  error: Error | null;
  refetch: () => unknown;
};

type Props<T> = {
  query: QueryLike<T>;
  /** Shown while the first load is in flight, e.g. <SkeletonRows />. */
  loading: ReactNode;
  /** Headline of the error state, e.g. "Couldn't load the leaderboard". */
  errorTitle: string;
  /** Illustration for the error state (components/illustrations); the retry icon otherwise. */
  errorArt?: ReactNode;
  children: (data: T) => ReactNode;
  /**
   * Set when the QueryState already sits inside a ScrollView or list. Otherwise the error state brings its
   * own scrolling, so it never gets clipped on a short window.
   */
  inScrollView?: boolean;
};

/**
 * The three states of a screen's main query, the same way everywhere: placeholder while loading,
 * an error with a retry button, then the content. Data that loaded once stays up if a refetch fails.
 */
export function QueryState<T>({ query, loading, errorTitle, errorArt, children, inScrollView }: Props<T>) {
  const fmt = useFormat();
  const { t } = useTranslation();
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) return loading;
  const State = inScrollView ? EmptyState : ScreenState;
  return (
    <State
      icon="retry"
      art={errorArt}
      title={errorTitle}
      hint={fmt.errorMessage(query.error)}
      action={<Button title={t('common.tryAgain')} variant="secondary" onPress={() => query.refetch()} />}
    />
  );
}
