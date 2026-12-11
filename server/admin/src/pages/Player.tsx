import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';

import { api } from '../api';
import { Avatar } from '../components/Avatar';
import { Icons } from '../components/Icons';
import { MediaCard } from '../components/MediaCard';
import { Tile, Tiles } from '../components/Tile';
import { message, useLoad } from '../hooks';
import type { PlayerDetail, PlayerSubmission } from '../types';
import { dateOf } from './Players';

const STATUS: Record<PlayerSubmission['status'], [label: string, tone: string]> = {
  pending: ['checking', 'warn'],
  valid: ['find', 'ok'],
  invalid: ['rejected', ''],
  error: ['error', 'warn'],
  removed: ['removed', 'bad'],
};

const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '–');
const year = (iso: string | null) => (iso ? String(new Date(iso).getFullYear()) : undefined);
const timeOf = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '–');

/** One player's record and what an admin can do about them. Player text is rendered as React text only. */
export function Player() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  // Back keeps the list's search; opened straight from a link, there's nothing to go back to.
  const back = useLocation().key === 'default' ? () => navigate('/players') : () => navigate(-1);
  const { data: p, error: loadError, loading, reload } = useLoad(() => api.get<PlayerDetail>(`/admin/players/${id}`), [id]);
  const [error, setError] = useState<string | null>(null);

  async function act(confirmText: string, run: () => Promise<unknown>) {
    if (!window.confirm(confirmText)) return;
    setError(null);
    try {
      await run();
    } catch (e) {
      setError(message(e));
    }
    await reload();
  }

  if (loading && !p) return <p className="muted">Loading…</p>;
  if (!p) return <p className="error">{loadError ?? 'Player not found.'}</p>;

  const name = p.username ?? 'this player';
  const reports = p.reportsAgainst;

  return (
    <section>
      <button className="link" onClick={back}>
        <Icons.back /> Players
      </button>
      {(error || loadError) && <p className="error">{error ?? loadError}</p>}

      <div className="card player-hero">
        {p.avatarUrl ? (
          <a href={p.avatarUrl} target="_blank" rel="noreferrer">
            <Avatar url={p.avatarUrl} name={p.username} size="lg" />
          </a>
        ) : (
          <Avatar url={null} name={p.username ?? p.displayName} size="lg" />
        )}
        <div className="player-id">
          <h1>
            {p.username ?? <span className="muted">no username</span>}
            {p.isPremium && <span className="pill premium">premium</span>}
            {p.bannedAt && <span className="pill bad">banned {dateOf(p.bannedAt)}</span>}
          </h1>
          <p className="muted">
            {p.displayName ? `${p.displayName} · ` : ''}
            {p.provider} sign-in · joined {dateOf(p.createdAt)}
            {p.usernameChangedAt ? ` · renamed ${dateOf(p.usernameChangedAt)}` : ''}
          </p>
          <code>{p.id}</code>
        </div>
        <div className="actions">
          {p.bannedAt ? (
            <button onClick={() => act(`Unban ${name}?`, () => api.post(`/admin/users/${p.id}/unban`))}>Unban</button>
          ) : (
            <button
              className="danger"
              onClick={() =>
                act(`Ban ${name}? They're signed out and hidden everywhere, and every report about them is closed.`, () =>
                  api.post(`/admin/users/${p.id}/ban`),
                )
              }
            >
              Ban
            </button>
          )}
          {p.username && (
            <button
              className="danger"
              onClick={() =>
                act(`Reset the username "${p.username}"? They must pick a new one, and nobody can take this one for 30 days.`, () =>
                  api.post(`/admin/users/${p.id}/reset-username`),
                )
              }
            >
              Reset username
            </button>
          )}
          {p.avatarUrl && (
            <button
              className="danger"
              onClick={() => act(`Remove ${name}'s profile picture? The file is deleted.`, () => api.post(`/admin/users/${p.id}/remove-avatar`))}
            >
              Remove picture
            </button>
          )}
        </div>
      </div>

      <Tiles>
        <Tile label="Finds" value={p.finds} />
        <Tile label="Points" value={p.points} hint={`${p.monthPoints} this month`} />
        <Tile label="Streak" value={`${p.streak} ${p.streak === 1 ? 'day' : 'days'}`} />
        <Tile label="Friends" value={p.friends} />
        <Tile label="Last find" value={shortDate(p.lastFindAt)} hint={year(p.lastFindAt)} />
        <Tile
          label="Last seen"
          value={shortDate(p.lastSeenAt)}
          hint={p.lastSeenAt ? new Date(p.lastSeenAt).toLocaleTimeString(undefined, { timeStyle: 'short' }) : undefined}
        />
      </Tiles>

      <div className="card report-summary">
        <strong>Reports about them</strong>
        <span className={`pill ${reports.open ? 'bad' : ''}`}>{reports.open} open</span>
        <span className="pill">{reports.actioned} actioned</span>
        <span className="pill">{reports.dismissed} dismissed</span>
        <span className="muted">· {p.reportsFiled} filed by them</span>
        {reports.open > 0 && <Link to="/moderation">Open the report queue →</Link>}
      </div>

      <h2 className="section-title">Recent photos</h2>
      {p.recentSubmissions.length === 0 && <p className="empty-state">No photos yet.</p>}
      <div className="cards compact">
        {p.recentSubmissions.map((s) => {
          const [label, tone] = STATUS[s.status];
          return (
            <MediaCard
              key={s.id}
              src={s.status !== 'removed' ? s.imageUrl : null}
              alt={`Photo for ${s.word}`}
              empty={s.status === 'removed' ? 'Photo removed' : 'Duplicate photo (not stored)'}
            >
              <p>
                <strong>{s.word}</strong> <span className="muted">· {s.date}</span>
              </p>
              <div className="pills">
                <span className={`pill ${tone}`}>{label}</span>
                {s.status === 'valid' && <span className="pill">{s.points} pts</span>}
                {s.hiddenAt && <span className="pill bad">hidden</span>}
              </div>
              <p className="muted">{timeOf(s.receivedAt)}</p>
              <div className="actions">
                {s.hiddenAt && s.status !== 'removed' && (
                  <button onClick={() => act('Show this photo again and dismiss the reports that hid it?', () => api.post(`/admin/submissions/${s.id}/unhide`))}>
                    Show again
                  </button>
                )}
                {s.status !== 'removed' && s.status !== 'pending' && (
                  <button
                    className="danger"
                    onClick={() =>
                      act('Remove this photo? Its points leave the leaderboard and the file is deleted.', () => api.post(`/admin/submissions/${s.id}/remove`))
                    }
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </MediaCard>
          );
        })}
      </div>
    </section>
  );
}
