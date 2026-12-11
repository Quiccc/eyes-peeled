import { useCallback, useEffect, useState } from 'react';

import { api } from '../api';
import { message } from '../hooks';
import { REPORT_REASONS, type ReportGroup, type ReportReason } from '../types';

type Status = ReportGroup['status'];

const STATUS_LABEL: Record<Status, string> = { open: 'Open', dismissed: 'Dismissed', actioned: 'Actioned' };
const REASON_LABEL: Record<ReportReason, string> = {
  inappropriate: 'inappropriate',
  spam: 'spam',
  cheating: 'cheating',
  other: 'other',
  wrong_result: 'wrong result',
  offensive_name: 'offensive name',
  offensive_picture: 'offensive picture',
};
/** Apple expects action within 24 hours; the age badge turns red at 20. */
const LATE_HOURS = 20;

const hoursSince = (iso: string) => (Date.now() - new Date(iso).getTime()) / 3_600_000;
const ago = (iso: string) => {
  const h = hoursSince(iso);
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} days`;
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The report queue, one card per reported photo or player. Everything players wrote (notes, usernames)
 * is rendered as React text, which escapes it: never as HTML.
 */
export function Moderation() {
  const [status, setStatus] = useState<Status>('open');
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [groups, setGroups] = useState<ReportGroup[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const page = useCallback(
    (before?: string) => {
      const q = new URLSearchParams({ status });
      if (reason) q.set('reason', reason);
      if (before) q.set('before', before);
      return api.get<ReportGroup[]>(`/admin/reports?${q}`);
    },
    [status, reason],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const first = await page();
      setGroups(first);
      setMore(first.length >= 50);
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function loadMore() {
    const last = groups[groups.length - 1];
    if (!last) return;
    try {
      const next = await page(last.lastAt);
      setGroups((g) => [...g, ...next]);
      setMore(next.length >= 50);
    } catch (e) {
      setError(message(e));
    }
  }

  async function act(confirmText: string | null, run: () => Promise<unknown>) {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(null);
    try {
      await run();
    } catch (e) {
      setError(message(e));
    }
    await reload();
  }

  return (
    <section>
      <div className="toolbar">
        <h2>Moderation</h2>
        <div className="tabs">
          {(['open', 'dismissed', 'actioned'] as const).map((s) => (
            <button key={s} className={s === status ? 'active' : ''} onClick={() => setStatus(s)}>
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason | '')} aria-label="Reason">
          <option value="">All reasons</option>
          {REPORT_REASONS.map((r) => (
            <option key={r} value={r}>
              {REASON_LABEL[r]}
            </option>
          ))}
        </select>
      </div>
      <p className="muted">Apple expects reports to be handled within 24 hours.</p>
      {error && <p className="error">{error}</p>}
      {!loading && groups.length === 0 && <p className="muted">No {STATUS_LABEL[status].toLowerCase()} reports.</p>}

      <div className="cards">
        {groups.map((g) => (
          <GroupCard key={g.key} group={g} act={act} />
        ))}
      </div>
      {more && (
        <p>
          <button onClick={() => void loadMore()}>Load more</button>
        </p>
      )}
    </section>
  );
}

function GroupCard({ group: g, act }: { group: ReportGroup; act: (confirm: string | null, run: () => Promise<unknown>) => Promise<void> }) {
  const user = g.target;
  const sub = g.submission;
  const name = user?.username ?? 'this user';
  const open = g.status === 'open';
  const disputed = g.reports.some((r) => r.reason === 'wrong_result');
  const counts = new Map<ReportReason, number>();
  for (const r of g.reports) counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1);
  const late = open && hoursSince(g.firstAt) >= LATE_HOURS;
  const close = (outcome: 'dismissed' | 'actioned') =>
    act(null, () =>
      api.post(
        '/admin/report-groups/close',
        sub ? { submissionId: sub.id, outcome } : user ? { userId: user.id, outcome } : g.key === 'deleted' ? { deleted: true, outcome } : { userId: g.key.slice(2), outcome },
      ),
    );

  return (
    <article className="card report">
      {sub && sub.status !== 'removed' && sub.imageUrl ? (
        <a href={sub.imageUrl} target="_blank" rel="noreferrer">
          <img src={sub.imageUrl} alt="Reported photo" loading="lazy" />
        </a>
      ) : (
        <div className="no-photo muted">
          {g.key === 'deleted'
            ? 'The photo or player was deleted'
            : !sub
              ? 'Player report (no photo)'
              : sub.status === 'removed'
                ? 'Photo removed'
                : 'Duplicate photo (not stored)'}
        </div>
      )}
      <div className="report-body">
        <p>
          <span className="pill">{plural(g.reports.length, 'report')}</span>{' '}
          {g.reporterCount > 1 && <span className="pill">{plural(g.reporterCount, 'player')}</span>}{' '}
          {sub?.hiddenAt && <span className="pill bad">hidden</span>}{' '}
          {open && <span className={`pill ${late ? 'bad' : ''}`}>{ago(g.firstAt)} old</span>}
        </p>
        <p className="chips">
          {[...counts].map(([reason, n]) => (
            <span key={reason} className={`pill ${reason === 'inappropriate' || reason.startsWith('offensive') ? 'bad' : ''}`}>
              {REASON_LABEL[reason]}
              {n > 1 ? ` ×${n}` : ''}
            </span>
          ))}
        </p>
        {sub && (
          <p className="muted">
            {sub.word ? `Word: ${sub.word} · ` : ''}checker {sub.status === 'valid' ? 'accepted' : sub.status === 'invalid' ? 'rejected' : sub.status}
            {sub.confidence != null ? ` (${Math.round(sub.confidence * 100)}%)` : ''}
          </p>
        )}

        <div className="report-user">
          {user?.avatarUrl && (
            <a href={user.avatarUrl} target="_blank" rel="noreferrer">
              <img className="report-avatar" src={user.avatarUrl} alt="Profile picture" loading="lazy" />
            </a>
          )}
          {user ? (
            <span>
              <strong>{user.username ?? 'no username'}</strong> {user.bannedAt && <span className="pill bad">banned</span>}
              <br />
              <span className="muted">
                {plural(g.history.reports, 'report')} in total · {plural(g.history.removedPhotos, 'photo')} removed
              </span>
              <br />
              <code className="muted">{user.id}</code>
            </span>
          ) : (
            <span className="muted">User deleted</span>
          )}
        </div>

        <ul className="report-list">
          {g.reports.map((r) => (
            <li key={r.id}>
              <span className="muted">
                {REASON_LABEL[r.reason]} · {r.reporter ?? 'deleted player'} · {new Date(r.createdAt).toLocaleString()}
                {r.review ? ` · reviewed: ${r.review}` : ''}
              </span>
              {r.note && <blockquote className="note">{r.note}</blockquote>}
            </li>
          ))}
        </ul>

        <div className="actions">
          {open && disputed && sub && (
            <>
              {sub.status === 'invalid' && (
                <button
                  className="primary"
                  onClick={() =>
                    act('Accept this photo? It becomes a find with the points it would have had.', () =>
                      api.post(`/admin/submissions/${sub.id}/review`, { decision: 'accept' }),
                    )
                  }
                >
                  Accept photo
                </button>
              )}
              {sub.status === 'valid' && (
                <button
                  className="danger"
                  onClick={() =>
                    act('Reject this photo? Its points leave the leaderboard. The file is kept.', () =>
                      api.post(`/admin/submissions/${sub.id}/review`, { decision: 'reject' }),
                    )
                  }
                >
                  Reject photo
                </button>
              )}
              <button onClick={() => act(null, () => api.post(`/admin/submissions/${sub.id}/review`, { decision: 'keep' }))}>Keep result</button>
            </>
          )}
          {sub?.hiddenAt && sub.status !== 'removed' && (
            <button onClick={() => act('Show this photo again and dismiss the reports that hid it?', () => api.post(`/admin/submissions/${sub.id}/unhide`))}>
              Show again
            </button>
          )}
          {sub && sub.status !== 'removed' && (
            <button
              className="danger"
              onClick={() =>
                act('Remove this photo? Its points leave the leaderboard and the file is deleted.', () =>
                  api.post(`/admin/submissions/${sub.id}/remove`),
                )
              }
            >
              Remove photo
            </button>
          )}
          {user?.avatarUrl && (
            <button
              className="danger"
              onClick={() => act(`Remove ${name}'s profile picture? The file is deleted.`, () => api.post(`/admin/users/${user.id}/remove-avatar`))}
            >
              Remove picture
            </button>
          )}
          {user &&
            (user.bannedAt ? (
              <button onClick={() => act(`Unban ${name}?`, () => api.post(`/admin/users/${user.id}/unban`))}>Unban</button>
            ) : (
              <button
                className="danger"
                onClick={() =>
                  act(`Ban ${name}? They're signed out and hidden everywhere, and every report about them is closed.`, () =>
                    api.post(`/admin/users/${user.id}/ban`),
                  )
                }
              >
                Ban user
              </button>
            ))}
          {open && !disputed && (
            <>
              <button onClick={() => void close('dismissed')}>Dismiss</button>
              <button onClick={() => void close('actioned')}>Mark handled</button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
