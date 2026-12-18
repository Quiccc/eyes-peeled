import { useMemo, useState } from 'react';

import { api } from '../api';
import { PageHeader } from '../components/PageHeader';
import { Segmented } from '../components/Segmented';
import { Tile, Tiles } from '../components/Tile';
import { addDays, formatDay, pct, useLoad, gameToday, waveStart } from '../hooks';
import { LEVEL, type WordDayStats } from '../types';

/** A word looks unfair when real players mostly fail it. */
const LOW_PASS = 0.3;
const MIN_ATTEMPTS = 5;

type Sort = 'newest' | 'oldest' | 'flagged';

const flagged = (r: WordDayStats) => r.passRate !== null && r.passRate < LOW_PASS && r.attempts >= MIN_ATTEMPTS;
const passOf = (valid: number, invalid: number) => (valid + invalid ? valid / (valid + invalid) : null);

type Day = { date: string; words: WordDayStats[]; attempts: number; valid: number; invalid: number; flagged: number };

/** Per game day: each word's attempts, finds and pass rate, with the day's totals on top. */
export function Stats() {
  const [to, setTo] = useState(gameToday);
  const [from, setFrom] = useState(() => addDays(gameToday(), -29));
  const [sort, setSort] = useState<Sort>('newest');
  const reversed = from > to;
  // A reversed range shows a message instead of the last range's numbers.
  const stats = useLoad(
    () => (reversed ? Promise.resolve([]) : api.get<WordDayStats[]>(`/admin/stats?from=${from}&to=${to}`)),
    [from, to],
  );

  // The server sends rows by date, easiest word first.
  const days = useMemo(() => {
    const byDate = new Map<string, Day>();
    for (const r of stats.data ?? []) {
      const d = byDate.get(r.date) ?? { date: r.date, words: [], attempts: 0, valid: 0, invalid: 0, flagged: 0 };
      d.words.push(r);
      d.attempts += r.attempts;
      d.valid += r.valid;
      d.invalid += r.invalid;
      if (flagged(r)) d.flagged += 1;
      byDate.set(r.date, d);
    }
    const list = [...byDate.values()];
    if (sort === 'oldest') return list;
    list.reverse();
    return sort === 'flagged' ? list.filter((d) => d.flagged > 0) : list;
  }, [stats.data, sort]);

  const totals = useMemo(() => {
    const t = { attempts: 0, valid: 0, invalid: 0, flagged: 0 };
    for (const r of stats.data ?? []) {
      t.attempts += r.attempts;
      t.valid += r.valid;
      t.invalid += r.invalid;
      if (flagged(r)) t.flagged += 1;
    }
    return t;
  }, [stats.data]);

  return (
    <section>
      <PageHeader
        title="Stats"
        sub={`Words in red: under ${pct(LOW_PASS)} of photos pass, with at least ${MIN_ATTEMPTS} attempts. That word may be unfair: try a few photos of it yourself, lower its threshold, or retire it.`}
      >
        <label className="field">
          From <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </label>
        <label className="field">
          To <input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </label>
        <Segmented
          label="Show"
          value={sort}
          onChange={setSort}
          options={[
            ['newest', 'Newest first'],
            ['oldest', 'Oldest first'],
            ['flagged', 'Needs a look'],
          ]}
        />
      </PageHeader>
      {reversed && <p className="error">"From" must be on or before "To".</p>}
      {stats.error && <p className="error">{stats.error}</p>}

      {stats.data && !reversed && (
        <Tiles>
          <Tile label="Attempts" value={totals.attempts} />
          <Tile label="Finds" value={totals.valid} />
          <Tile label="Overall pass rate" value={pct(passOf(totals.valid, totals.invalid))} />
          <Tile label="Words needing a look" value={totals.flagged} tone={totals.flagged ? 'bad' : undefined} />
        </Tiles>
      )}

      {stats.data && !reversed && days.length === 0 && (
        <p className="empty-state">{sort === 'flagged' ? 'No word looks unfair in this range.' : 'No days in this range.'}</p>
      )}

      <div className="day-grid wide">
        {days.map((d) => (
          <article key={d.date} className={`card day-card ${d.flagged ? 'flagged' : ''}`}>
            <header className="day-head">
              <strong>{formatDay(d.date)}</strong>
              <span className="pill">{d.attempts} attempts</span>
              <span className="pill ok">{d.valid} finds</span>
              <span className="pill">{pct(passOf(d.valid, d.invalid))} pass</span>
              {d.flagged > 0 && <span className="pill bad">{d.flagged} needs a look</span>}
            </header>
            <div className="table-wrap">
              <table className="day-table">
                <thead>
                  <tr>
                    <th>Level</th>
                    <th>Word</th>
                    <th className="num">Attempts</th>
                    <th className="num">Finds</th>
                    <th className="num">Rejected</th>
                    <th className="num">Pass</th>
                    <th className="num">Finders</th>
                    <th className="num" title="Average checker score of rejected photos: close to the threshold means maybe too strict">
                      Avg. rejected
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.words.map((r) => (
                    <tr key={`${r.wave}:${r.difficulty}`} className={flagged(r) ? 'flagged' : ''}>
                      <td className="nowrap">
                        <span className={`pill ${r.difficulty}`}>{LEVEL[r.difficulty]}</span>{' '}
                        <span className="muted" title="The wave: players whose day starts at this time">
                          {waveStart(r.wave)}
                        </span>
                      </td>
                      <td>
                        <strong>{r.label}</strong>
                      </td>
                      <td className="num">{r.attempts}</td>
                      <td className="num">{r.valid}</td>
                      <td className="num">{r.invalid}</td>
                      <td className={`num ${flagged(r) ? 'bad' : ''}`}>{pct(r.passRate)}</td>
                      <td className="num">{r.finders}</td>
                      <td className="num">{r.avgInvalidConfidence ?? '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
