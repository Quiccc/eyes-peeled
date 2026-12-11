import { Fragment, useCallback, useEffect, useState } from 'react';

import { api } from '../api';
import { LoadMore } from '../components/LoadMore';
import { MediaCard } from '../components/MediaCard';
import { PageHeader } from '../components/PageHeader';
import { Segmented } from '../components/Segmented';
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
    let failed: string | null = null;
    try {
      await api.post(`/admin/bugs/${id}/status`, { status: next });
    } catch (e) {
      failed = message(e);
    }
    await reload();
    // After the reload, which clears old errors.
    if (failed) setError(failed);
  }

  return (
    <section>
      <PageHeader title="Bugs" sub="Bugs players reported from the app. Close one once it's fixed or not a bug.">
        <Segmented
          label="Status"
          value={status}
          onChange={setStatus}
          options={(['open', 'closed'] as const).map((s) => [s, STATUS_LABEL[s]] as const)}
        />
      </PageHeader>
      {error && <p className="error">{error}</p>}
      {!loading && bugs.length === 0 && <p className="empty-state">No {STATUS_LABEL[status].toLowerCase()} bug reports.</p>}

      <div className="cards">
        {bugs.map((b) => (
          <BugCard key={b.id} bug={b} onStatus={(next) => void setBugStatus(b.id, next)} />
        ))}
      </div>
      <LoadMore show={more} onClick={() => void loadMore()} />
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
    <MediaCard src={b.screenshotUrl} alt="Screenshot">
      <p>
        <strong>{b.reporter ?? 'Deleted account'}</strong> <span className="muted">· {when(b.createdAt)}</span>
      </p>
      <div className="pills">
        {!b.screenshotUrl && <span className="pill">no screenshot</span>}
        {b.closedAt && <span className="pill ok">closed {when(b.closedAt)}</span>}
      </div>
      <blockquote className="note">{b.description}</blockquote>
      <dl className="kv">
        {details.map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value ?? '–'}</dd>
          </Fragment>
        ))}
      </dl>
      <div className="actions">
        {b.status === 'open' ? (
          <button className="success" onClick={() => onStatus('closed')}>
            Close
          </button>
        ) : (
          <button onClick={() => onStatus('open')}>Reopen</button>
        )}
      </div>
    </MediaCard>
  );
}
