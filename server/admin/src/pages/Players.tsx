import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { api } from '../api';
import { Avatar } from '../components/Avatar';
import { LoadMore } from '../components/LoadMore';
import { PageHeader } from '../components/PageHeader';
import { Segmented } from '../components/Segmented';
import { message } from '../hooks';
import type { PlayerRow } from '../types';

type Filter = 'all' | 'banned' | 'premium' | 'reported';

const FILTER_LABEL: Record<Filter, string> = { all: 'All', banned: 'Banned', premium: 'Premium', reported: 'Reported' };
const PAGE = 50;

export const dateOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '–');

/**
 * Find a player by username, name or id. The search and filter live in the URL, so going back from a
 * player's page shows the same list. Names are rendered as React text, never as HTML.
 */
export function Players() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const filter = (params.get('filter') as Filter | null) ?? 'all';
  const [typed, setTyped] = useState(q);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const set = useCallback(
    (next: { q?: string; filter?: Filter }) => {
      const p = new URLSearchParams(params);
      for (const [k, v] of Object.entries(next)) {
        if (v && !(k === 'filter' && v === 'all')) p.set(k, v);
        else p.delete(k);
      }
      setParams(p, { replace: true });
    },
    [params, setParams],
  );

  // Search as you type, once typing pauses.
  useEffect(() => {
    if (typed.trim() === q) return;
    const timer = setTimeout(() => set({ q: typed.trim() }), 300);
    return () => clearTimeout(timer);
  }, [typed, q, set]);

  const page = useCallback(
    (offset: number) => {
      const p = new URLSearchParams({ filter, offset: String(offset) });
      if (q) p.set('q', q);
      return api.get<PlayerRow[]>(`/admin/players?${p}`);
    },
    [q, filter],
  );

  useEffect(() => {
    let live = true;
    setLoading(true);
    page(0)
      .then((first) => {
        if (!live) return;
        setPlayers(first);
        setMore(first.length >= PAGE);
        setError(null);
      })
      .catch((e) => live && setError(message(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [page]);

  async function loadMore() {
    try {
      const next = await page(players.length);
      setPlayers((p) => [...p, ...next]);
      setMore(next.length >= PAGE);
    } catch (e) {
      setError(message(e));
    }
  }

  return (
    <section>
      <PageHeader title="Players" sub="Find a player by username, name or id, and open their record.">
        <input
          type="search"
          className="search"
          placeholder="Search players"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          aria-label="Search players by username, name or player id"
        />
        <Segmented
          label="Filter"
          value={filter}
          onChange={(f) => set({ filter: f })}
          options={(Object.keys(FILTER_LABEL) as Filter[]).map((f) => [f, FILTER_LABEL[f]] as const)}
        />
      </PageHeader>
      {error && <p className="error">{error}</p>}
      {!loading && players.length === 0 && <p className="empty-state">No players found.</p>}

      {players.length > 0 && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th>Sign-in</th>
                <th className="num">Finds</th>
                <th>Last find</th>
                <th className="num">Open reports</th>
                <th>Joined</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.id} className={p.bannedAt ? 'flagged' : ''}>
                  <td>
                    <div className="player-cell">
                      <Link to={`/players/${p.id}`} className="player-link">
                        <Avatar url={p.avatarUrl} name={p.username ?? p.displayName} />
                        <strong>{p.username ?? 'no username'}</strong>
                      </Link>
                      {p.displayName && p.displayName !== p.username && <span className="muted">{p.displayName}</span>}
                      {p.isPremium && <span className="pill premium">premium</span>}
                      {p.bannedAt && <span className="pill bad">banned</span>}
                    </div>
                  </td>
                  <td className="muted">{p.provider}</td>
                  <td className="num">{p.finds}</td>
                  <td className="nowrap">{dateOf(p.lastFindAt)}</td>
                  <td className="num">{p.openReports ? <span className="pill bad">{p.openReports}</span> : ''}</td>
                  <td className="nowrap">{dateOf(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LoadMore show={more} onClick={() => void loadMore()} />
    </section>
  );
}
