import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';

import { api } from '../api';
import { Avatar } from '../components/Avatar';
import { LoadMore } from '../components/LoadMore';
import { PageHeader } from '../components/PageHeader';
import { Segmented } from '../components/Segmented';
import { message, useAutoRefresh, useLoad } from '../hooks';
import type { PlayerDetail, ReportCounts, ReportGroup, ReportReason } from '../types';

type Status = ReportGroup['status'];
type Kind = keyof ReportCounts;

const PAGE = 50;
const STATUS_LABEL: Record<Status, string> = { open: 'Open', dismissed: 'Dismissed', actioned: 'Actioned' };
const KIND_LABEL: Record<Kind, string> = {
  all: 'All',
  disputed: 'Disputed results',
  photo: 'Photos',
  player: 'Names & pictures',
  auto: 'Auto flags',
};
const REASON_LABEL: Record<ReportReason, string> = {
  inappropriate: 'inappropriate',
  spam: 'spam',
  cheating: 'cheating',
  other: 'other',
  wrong_result: 'wrong result',
  offensive_name: 'offensive name',
  offensive_picture: 'offensive picture',
  auto_flag: 'auto flag',
};
const SOURCE_LABEL: Record<string, string> = {
  live: 'looks like a live photo',
  screen: 'looks like a photo of a screen',
  print: 'looks like a print or drawing',
  internet_or_stock: 'looks downloaded or stock',
  edited: 'looks edited',
  unsure: 'source unclear',
};
const ATTESTATION_LABEL: Record<string, string> = {
  verified: 'sent from the app on a real device',
  verified_weak: 'weak device check (no hardware-backed integrity, or a screen-recording app)',
  missing: 'no device check (older app or script)',
  failed: 'device check failed',
};
const severe = (r: ReportReason) => r === 'inappropriate' || r.startsWith('offensive');

/** Apple expects action within 24 hours: the age turns gold at 12 and red at 20. */
const WARN_HOURS = 12;
const LATE_HOURS = 20;

const hoursSince = (iso: string) => (Date.now() - new Date(iso).getTime()) / 3_600_000;
const ago = (iso: string) => {
  const h = hoursSince(iso);
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} days`;
};
const ageTone = (iso: string) => (hoursSince(iso) >= LATE_HOURS ? 'bad' : hoursSince(iso) >= WARN_HOURS ? 'warn' : '');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The reasons in a group, most frequent first. */
function reasonsOf(g: ReportGroup): [ReportReason, number][] {
  const counts = new Map<ReportReason, number>();
  for (const r of g.reports) counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

type Act = (confirmText: string | null, run: () => Promise<unknown>) => Promise<void>;

/**
 * The report queue as an inbox: the list on the left (open reports oldest first, so the 24-hour deadline
 * comes first), the chosen report on the right with everything needed to decide. After an action the next
 * report opens. Everything players wrote (notes, usernames) is rendered as React text, never as HTML.
 */
export function Moderation() {
  const [status, setStatus] = useState<Status>('open');
  const [kind, setKind] = useState<Kind>('all');
  const [groups, setGroups] = useState<ReportGroup[]>([]);
  const [counts, setCounts] = useState<ReportCounts | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const oldestFirst = status === 'open';
  const page = useCallback(
    (shown: ReportGroup[]) => {
      const q = new URLSearchParams({ status, kind, order: oldestFirst ? 'oldest' : 'newest' });
      if (oldestFirst) q.set('offset', String(shown.length));
      else if (shown.length) q.set('before', shown[shown.length - 1]!.lastAt);
      return api.get<ReportGroup[]>(`/admin/reports?${q}`);
    },
    [status, kind, oldestFirst],
  );

  /**
   * Reload the list. `keepAt`: the position to select if the selected report left the list (the next one).
   * `quiet`: a background refresh, with no loading state and no error message if it fails.
   */
  const reload = useCallback(
    async (keepAt?: number, quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const [first, c] = await Promise.all([page([]), api.get<ReportCounts>(`/admin/reports/counts?status=${status}`)]);
        setGroups(first);
        setCounts(c);
        setMore(first.length >= PAGE);
        setSelected((current) => {
          if (current && first.some((g) => g.key === current)) return current;
          if (keepAt !== undefined && first.length) return first[Math.min(keepAt, first.length - 1)]!.key;
          // On a wide screen, open the first report straight away.
          return first.length && window.matchMedia('(min-width: 1000px)').matches ? first[0]!.key : null;
        });
        if (!quiet) setError(null);
      } catch (e) {
        if (!quiet) setError(message(e));
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [page, status],
  );

  useEffect(() => {
    setSelected(null);
    void reload();
  }, [reload]);

  // New reports show up without leaving the page: every minute, when you come back to the tab, and when
  // you click Moderation in the sidebar. Skipped during an action, and after "Load more" (it would drop
  // the extra pages).
  const busy = useRef(false);
  const shown = useRef({ count: 0, index: -1 });
  const refresh = useCallback(() => {
    if (busy.current || shown.current.count > PAGE) return;
    const at = shown.current.index;
    void reload(at >= 0 ? at : undefined, true);
  }, [reload]);
  useAutoRefresh(refresh);
  const navKey = useLocation().key;
  const firstVisit = useRef(true);
  useEffect(() => {
    if (firstVisit.current) {
      firstVisit.current = false;
      return;
    }
    refresh();
  }, [navKey, refresh]);

  async function loadMore() {
    try {
      const next = await page(groups);
      setGroups((g) => [...g, ...next]);
      setMore(next.length >= PAGE);
    } catch (e) {
      setError(message(e));
    }
  }

  const index = groups.findIndex((g) => g.key === selected);
  const current = index >= 0 ? groups[index]! : null;
  useEffect(() => {
    shown.current = { count: groups.length, index };
  }, [groups.length, index]);

  const act: Act = async (confirmText, run) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(null);
    busy.current = true;
    let failed: string | null = null;
    try {
      await run();
    } catch (e) {
      failed = message(e);
    }
    // The handled report usually leaves the list: the one after it takes its place.
    if (current) setSelected(null);
    await reload(index >= 0 ? index : undefined);
    busy.current = false;
    // After the reload, which clears old errors, so the admin sees why an action failed.
    if (failed) setError(failed);
  };

  function open(key: string) {
    setSelected(key);
    if (!window.matchMedia('(min-width: 1000px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }

  return (
    <section>
      <PageHeader title="Moderation" sub="Reports from players. Apple expects each to be handled within 24 hours: the oldest are on top.">
        <Segmented
          label="Status"
          value={status}
          onChange={setStatus}
          options={(['open', 'dismissed', 'actioned'] as const).map((s) => [s, STATUS_LABEL[s]] as const)}
        />
      </PageHeader>

      <div className="kind-tabs" role="tablist" aria-label="Report type">
        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
          <button key={k} role="tab" aria-selected={k === kind} className={k === kind ? 'active' : ''} onClick={() => setKind(k)}>
            {KIND_LABEL[k]}
            {counts && <span className="count">{counts[k]}</span>}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}

      {!loading && groups.length === 0 ? (
        <p className="empty-state">
          {status === 'open' ? 'Nothing to moderate here. All caught up!' : `No ${STATUS_LABEL[status].toLowerCase()} reports.`}
        </p>
      ) : (
        <div className="inbox">
          <div className="queue card" ref={listRef}>
            {groups.map((g) => (
              <QueueRow key={g.key} group={g} active={g.key === selected} onOpen={() => open(g.key)} />
            ))}
            <LoadMore show={more} onClick={() => void loadMore()} />
          </div>
          <div className="detail" ref={detailRef}>
            {current ? (
              <Detail
                key={current.key}
                group={current}
                position={`${index + 1} of ${groups.length}${more ? '+' : ''}`}
                act={act}
                onBack={() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              />
            ) : (
              <p className="empty-state">Select a report from the list.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function QueueRow({ group: g, active, onOpen }: { group: ReportGroup; active: boolean; onOpen: () => void }) {
  const sub = g.submission;
  const [top] = reasonsOf(g);
  const thumb = sub && sub.status !== 'removed' ? sub.imageUrl : null;
  return (
    <button className={`queue-row ${active ? 'active' : ''}`} onClick={onOpen} aria-current={active}>
      {thumb ? (
        <img className="thumb" src={thumb} alt="" loading="lazy" />
      ) : sub ? (
        <span className="thumb thumb-empty">{sub.status === 'removed' ? 'removed' : 'no photo'}</span>
      ) : (
        <Avatar url={g.target?.avatarUrl ?? null} name={g.target?.username ?? null} size="md" />
      )}
      <span className="queue-main">
        <span className="queue-title">
          {sub ? (sub.word ?? 'photo') : g.target ? `@${g.target.username ?? 'no username'}` : 'deleted'}
        </span>
        <span className="pills">
          {top && <span className={`pill ${severe(top[0]) ? 'bad' : ''}`}>{REASON_LABEL[top[0]]}</span>}
          {g.reports.length > 1 && <span className="muted">×{g.reports.length}</span>}
          {sub?.hiddenAt && <span className="pill bad">hidden</span>}
        </span>
      </span>
      {g.status === 'open' ? (
        <span className={`pill age ${ageTone(g.firstAt)}`}>{ago(g.firstAt)}</span>
      ) : (
        <span className="muted age">{ago(g.lastAt)} ago</span>
      )}
    </button>
  );
}

function Detail({ group: g, position, act, onBack }: { group: ReportGroup; position: string; act: Act; onBack: () => void }) {
  const user = g.target;
  const sub = g.submission;
  const name = user?.username ?? 'this player';
  const open = g.status === 'open';
  // A disputed result, or a find the server flagged as suspicious: both get a verdict decision.
  const disputed = g.reports.some((r) => r.reason === 'wrong_result' || r.reason === 'auto_flag');
  const close = (outcome: 'dismissed' | 'actioned') =>
    act(null, () =>
      api.post(
        '/admin/report-groups/close',
        sub ? { submissionId: sub.id, outcome } : user ? { userId: user.id, outcome } : g.key === 'deleted' ? { deleted: true, outcome } : { userId: g.key.slice(2), outcome },
      ),
    );

  const decisions = open && (disputed && sub ? (
    <>
      {sub.status === 'invalid' && sub.imageUrl && (
        <button
          className="success"
          onClick={() => act('Accept this photo? It becomes a find with the points it would have had.', () => api.post(`/admin/submissions/${sub.id}/review`, { decision: 'accept' }))}
        >
          Accept photo
        </button>
      )}
      {sub.status === 'valid' && (
        <button
          className="danger"
          onClick={() => act('Reject this photo? Its points leave the leaderboard. The file is kept.', () => api.post(`/admin/submissions/${sub.id}/review`, { decision: 'reject' }))}
        >
          Reject photo
        </button>
      )}
      <button onClick={() => act(null, () => api.post(`/admin/submissions/${sub.id}/review`, { decision: 'keep' }))}>Keep result</button>
    </>
  ) : (
    <>
      <button onClick={() => void close('dismissed')}>Dismiss</button>
      <button className="primary" onClick={() => void close('actioned')}>
        Mark handled
      </button>
    </>
  ));

  const content = (
    <>
      {sub?.hiddenAt && sub.status !== 'removed' && (
        <button onClick={() => act('Show this photo again and dismiss the reports that hid it?', () => api.post(`/admin/submissions/${sub.id}/unhide`))}>Show again</button>
      )}
      {sub && sub.status !== 'removed' && (
        <button
          className="danger"
          onClick={() => act('Remove this photo? Its points leave the leaderboard and the file is deleted.', () => api.post(`/admin/submissions/${sub.id}/remove`))}
        >
          Remove photo
        </button>
      )}
      {user?.avatarUrl && (
        <button className="danger" onClick={() => act(`Remove ${name}'s profile picture? The file is deleted.`, () => api.post(`/admin/users/${user.id}/remove-avatar`))}>
          Remove picture
        </button>
      )}
    </>
  );

  const playerAction =
    user &&
    (user.bannedAt ? (
      <button onClick={() => act(`Unban ${name}?`, () => api.post(`/admin/users/${user.id}/unban`))}>Unban</button>
    ) : (
      <button
        className="danger"
        onClick={() =>
          act(`Ban ${name}? They're signed out and hidden everywhere, and every report about them is closed.`, () => api.post(`/admin/users/${user.id}/ban`))
        }
      >
        Ban player
      </button>
    ));

  return (
    <article className="card detail-card">
      <div className="detail-top">
        <button className="link back" onClick={onBack}>
          ← List
        </button>
        <span className="muted">{position}</span>
      </div>

      {sub ? (
        sub.status !== 'removed' && sub.imageUrl ? (
          <a className="detail-media" href={sub.imageUrl} target="_blank" rel="noreferrer">
            <img src={sub.imageUrl} alt="Reported photo" />
          </a>
        ) : (
          <div className="detail-media media-empty">{sub.status === 'removed' ? 'Photo removed' : 'Duplicate photo (not stored)'}</div>
        )
      ) : user ? (
        <div className="detail-media detail-player">
          {user.avatarUrl ? (
            <a href={user.avatarUrl} target="_blank" rel="noreferrer">
              <img className="detail-avatar" src={user.avatarUrl} alt="Reported profile picture" />
            </a>
          ) : (
            <Avatar url={null} name={user.username} size="lg" />
          )}
          <strong className="detail-name">@{user.username ?? 'no username'}</strong>
        </div>
      ) : null}

      <div className="detail-body">
        <div className="pills">
          {reasonsOf(g).map(([reason, n]) => (
            <span key={reason} className={`pill ${severe(reason) ? 'bad' : ''}`}>
              {REASON_LABEL[reason]}
              {n > 1 ? ` ×${n}` : ''}
            </span>
          ))}
          {sub?.hiddenAt && <span className="pill bad">hidden from players</span>}
          {open && <span className={`pill ${ageTone(g.firstAt) || 'warn'}`}>waiting {ago(g.firstAt)}</span>}
          {g.reporterCount > 1 && <span className="pill">{plural(g.reporterCount, 'player')} reported</span>}
        </div>
        {sub && (
          <p className="muted">
            {sub.word && (
              <>
                Word <strong className="text">{sub.word}</strong> ·{' '}
              </>
            )}
            the checker {sub.status === 'valid' ? 'accepted' : sub.status === 'invalid' ? 'rejected' : sub.status} it
            {sub.confidence != null ? ` (${Math.round(sub.confidence * 100)}%)` : ''} · sent {when(sub.receivedAt)}
            {sub.source && sub.source !== 'live' && (
              <>
                {' '}
                · <span className={sub.source === 'unsure' ? '' : 'bad'}>{SOURCE_LABEL[sub.source] ?? sub.source}</span>
              </>
            )}
            {sub.attestation && (
              <>
                {' '}
                · <span className={sub.attestation === 'verified' ? '' : 'bad'}>{ATTESTATION_LABEL[sub.attestation] ?? sub.attestation}</span>
              </>
            )}
          </p>
        )}

        <h3 className="detail-label">Reports</h3>
        <ul className="report-list">
          {g.reports.map((r) => (
            <li key={r.id}>
              <span className="muted">
                <strong className="text">{r.reporter ?? (r.reason === 'auto_flag' ? 'Eyes Peeled' : 'deleted player')}</strong> · {REASON_LABEL[r.reason]} · {when(r.createdAt)}
                {r.review ? ` · reviewed: ${r.review}` : ''}
              </span>
              {r.note && <blockquote className="note">{r.note}</blockquote>}
            </li>
          ))}
        </ul>

        {user ? <PlayerContext target={user} history={g.history} /> : <p className="muted">The player deleted their account.</p>}

        <div className="action-groups">
          {decisions && <ActionGroup label="Decision">{decisions}</ActionGroup>}
          {(sub?.status !== 'removed' && sub) || user?.avatarUrl ? <ActionGroup label="Content">{content}</ActionGroup> : null}
          {playerAction && <ActionGroup label="Player">{playerAction}</ActionGroup>}
        </div>
      </div>
    </article>
  );
}

function ActionGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="action-group">
      <span className="detail-label">{label}</span>
      <div className="actions">{children}</div>
    </div>
  );
}

/** The reported player's record, so a decision doesn't need another page. */
function PlayerContext({ target, history }: { target: NonNullable<ReportGroup['target']>; history: ReportGroup['history'] }) {
  const { data: p } = useLoad(() => api.get<PlayerDetail>(`/admin/players/${target.id}`), [target.id]);
  return (
    <div className="player-context">
      <Avatar url={target.avatarUrl} name={target.username} size="md" />
      <div className="player-context-main">
        <Link to={`/players/${target.id}`} className="text">
          <strong>@{target.username ?? 'no username'}</strong>
        </Link>{' '}
        {target.bannedAt && <span className="pill bad">banned</span>}
        {p?.isPremium && <span className="pill premium">premium</span>}
        <div className="muted">
          {plural(history.reports, 'report')} ever · {plural(history.removedPhotos, 'photo')} removed
          {p && (
            <>
              {' '}
              · {plural(p.finds, 'find')} · joined {new Date(p.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
            </>
          )}
        </div>
      </div>
      <Link to={`/players/${target.id}`} className="player-context-link">
        Open player →
      </Link>
    </div>
  );
}
