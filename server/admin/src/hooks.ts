import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from './api';

/** Load data on mount and when `deps` change; `reload` refetches. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const run = useCallback(load, deps);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await run());
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [run]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload };
}

export function message(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return e instanceof Error ? e.message : 'Something went wrong.';
}

export const pct = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v * 100)}%`);

/**
 * Players get their words around local noon, in release waves (server/src/domain/waves.ts), each on its own date
 * and group: the server says what each wave plays today. The panel's own "today" (default month and date ranges)
 * is the reference wave's, whose days start at 12:00 UTC (DEFAULT_WAVE in server/src/lib/time.ts).
 */
const REFERENCE_WAVE = 12;

/** Today's game date (YYYY-MM-DD) in the reference wave. */
export const gameToday = () => new Date(Date.now() - REFERENCE_WAVE * 3_600_000).toISOString().slice(0, 10);

/** When a wave's day starts, e.g. "02:00 UTC" (wave -2 starts the evening before: "22:00 UTC"). */
export const waveStart = (wave: number) => `${String(((wave % 24) + 24) % 24).padStart(2, '0')}:00 UTC`;

export const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

export const formatDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * Calls `refresh` every `everyMs` while the tab is visible, and when you come back to the tab, so a page
 * left open shows new data. Runs at most once every few seconds (coming back fires both focus and visibility).
 */
export function useAutoRefresh(refresh: () => void, everyMs = 60_000) {
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  }, [refresh]);
  useEffect(() => {
    let last = Date.now();
    const run = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 3_000) return;
      last = Date.now();
      latest.current();
    };
    const timer = window.setInterval(run, everyMs);
    document.addEventListener('visibilitychange', run);
    window.addEventListener('focus', run);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('focus', run);
    };
  }, [everyMs]);
}
