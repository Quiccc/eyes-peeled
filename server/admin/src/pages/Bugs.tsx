import { useCallback, useEffect, useState } from 'react';

import { api } from '../api';
import { message } from '../hooks';
import type { BugReport } from '../types';

type Status = BugReport['status'];

const STATUS_LABEL: Record<Status, string> = { open: 'Open', closed: 'Closed' };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Bugs players reported from the app (Profile, Report a bug), newest first. Everything players wrote and
 * every device detail is rendered as React text, which escapes it: never as HTML.
 */
export function Bugs() {
  const [status, setStatus] = useState<Status>('open');
  const [bugs, setBugs] = useState<BugReport[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const page = useCallback(
    (before?: string) => {
      const q = new URLSearchParams({ status });
      if (before) q.set('before', before);
      return api.get<BugReport[]>(`/admin/bugs?${q}`);
    },
    [status],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const first = await page();
      setBugs(first);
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
    const last = bugs[bugs.length - 1];
    if (!last) return;
    try {
      const next = await page(last.createdAt);
      setBugs((b) => [...b, ...next]);
      setMore(next.length >= 50);
    } catch (e) {
      setError(message(e));
    }
  }

  async function setBugStatus(id: string, next: Status) {
    setError(null);
    try {
      await api.post(`/admin/bugs/${id}/status`, { status: next });
    } catch (e) {
      setError(message(e));
    }
    await reload();
  }

  return (
    <section>
      <div className="toolbar">
        <h2>Bugs</h2>
        <div className="tabs">
          {(['open', 'closed'] as const).map((s) => (
            <button key={s} className={s === status ? 'active' : ''} onClick={() => setStatus(s)}>
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </div>
      <p className="muted">Bugs players reported from the app. Close one once it's fixed or not a bug.</p>
      {error && <p className="error">{error}</p>}
      {!loading && bugs.length === 0 && <p className="muted">No {STATUS_LABEL[status].toLowerCase()} bug reports.</p>}

      <div className="cards">
        {bugs.map((b) => (
          <BugCard key={b.id} bug={b} onStatus={(next) => void setBugStatus(b.id, next)} />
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

function BugCard({ bug: b, onStatus }: { bug: BugReport; onStatus: (next: Status) => void }) {
  const d = b.device;
  const app = [d.appVersion, d.build ? `(build ${d.build})` : null].filter(Boolean).join(' ');
  const system = [d.platform, d.osVersion].filter(Boolean).join(' ');
  const details: [string, string | null][] = [
    ['App', app || null],
    ['System', system || null],
    ['Device', d.deviceModel],
    ['Language', d.locale],
  ];

  return (
    <article className="card report">
      {b.screenshotUrl ? (
        <a href={b.screenshotUrl} target="_blank" rel="noreferrer">
          <img src={b.screenshotUrl} alt="Screenshot" loading="lazy" />
        </a>
      ) : (
        <div className="no-photo muted">No screenshot</div>
      )}
      <div className="report-body">
        <p>
          <strong>{b.reporter ?? 'Deleted account'}</strong> <span className="muted">· {when(b.createdAt)}</span>
          {b.closedAt && <span className="muted"> · closed {when(b.closedAt)}</span>}
        </p>
        <blockquote className="note bug-text">{b.description}</blockquote>
        <dl className="bug-device">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt className="muted">{label}</dt>
              <dd>{value ?? '–'}</dd>
            </div>
          ))}
        </dl>
        <div className="actions">
          {b.status === 'open' ? (
            <button className="primary" onClick={() => onStatus('closed')}>
              Close
            </button>
          ) : (
            <button onClick={() => onStatus('open')}>Reopen</button>
          )}
        </div>
      </div>
    </article>
  );
}
