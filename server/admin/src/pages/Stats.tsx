import { Fragment, useMemo, useState } from 'react';

import { api } from '../api';
import { PageHeader } from '../components/PageHeader';
import { Segmented } from '../components/Segmented';
import { Tile, Tiles } from '../components/Tile';
import { addDays, formatDay, pct, useLoad, gameToday } from '../hooks';
import { LEVEL, type Difficulty, type WordDayStats } from '../types';

/** A word looks unfair when real players mostly fail it. */
const LOW_PASS = 0.3;
const MIN_ATTEMPTS = 5;

type View = 'word' | 'day';
type Show = 'all' | 'flagged';

const passOf = (valid: number, invalid: number) => (valid + invalid ? valid / (valid + invalid) : null);
const isUnfair = (attempts: number, passRate: number | null) => passRate !== null && passRate < LOW_PASS && attempts >= MIN_ATTEMPTS;
const flagged = (r: WordDayStats) => isUnfair(r.attempts, r.passRate);

/** One word's numbers over the whole range, across every region and day it was played. */
type WordTotal = {
  wordId: string;
  label: string;
  difficulty: Difficulty;
  /** Region-days it was one of the words. */
  played: number;
  attempts: number;
  valid: number;
  invalid: number;
  passRate: number | null;
  avgInvalidConfidence: number | null;
  flagged: boolean;
};

/** One region on one day: the month's group it played and its words' rows, easiest first. */
type RegionDay = { wave: number; places: string; utc: string; slot: number; rows: WordDayStats[]; attempts: number };
type Day = { date: string; regions: RegionDay[]; attempts: number; valid: number; invalid: number; flagged: number };

function byWord(rows: WordDayStats[]): WordTotal[] {
  const map = new Map<string, WordTotal & { confSum: number; confN: number }>();
  for (const r of rows) {
    const w = map.get(r.wordId) ?? {
      wordId: r.wordId,
      label: r.label,
      difficulty: r.difficulty,
      played: 0,
      attempts: 0,
      valid: 0,
      invalid: 0,
      passRate: null,
      avgInvalidConfidence: null,
      flagged: false,
      confSum: 0,
      confN: 0,
    };
    w.played += 1;
    w.attempts += r.attempts;
    w.valid += r.valid;
    w.invalid += r.invalid;
    // Weight each day's average of rejected photos by how many it was taken over.
    if (r.avgInvalidConfidence !== null) {
      w.confSum += r.avgInvalidConfidence * r.invalid;
      w.confN += r.invalid;
    }
    map.set(r.wordId, w);
  }
  return [...map.values()]
    .map(({ confSum, confN, ...w }) => {
      const passRate = passOf(w.valid, w.invalid);
      return {
        ...w,
        passRate,
        avgInvalidConfidence: confN ? Math.round((confSum / confN) * 1000) / 1000 : null,
        flagged: isUnfair(w.attempts, passRate),
      };
    })
    .sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.attempts - a.attempts || a.label.localeCompare(b.label));
}

/** The server sends rows by date, then region east to west, then easiest word first. */
function byDay(rows: WordDayStats[]): Day[] {
  const days = new Map<string, Day>();
  for (const r of rows) {
    const d = days.get(r.date) ?? { date: r.date, regions: [], attempts: 0, valid: 0, invalid: 0, flagged: 0 };
    let region = d.regions.at(-1);
    if (region?.wave !== r.wave) {
      region = { wave: r.wave, places: r.places, utc: r.utc, slot: r.slot, rows: [], attempts: 0 };
      d.regions.push(region);
    }
    region.rows.push(r);
    region.attempts += r.attempts;
    d.attempts += r.attempts;
    d.valid += r.valid;
    d.invalid += r.invalid;
    if (flagged(r)) d.flagged += 1;
    days.set(r.date, d);
  }
  return [...days.values()].reverse();
}

/** Each word's attempts, finds and pass rate: added up per word, or per day and region. */
export function Stats() {
  const [to, setTo] = useState(gameToday);
  const [from, setFrom] = useState(() => addDays(gameToday(), -29));
  const [view, setView] = useState<View>('word');
  const [show, setShow] = useState<Show>('all');
  const reversed = from > to;
  // A reversed range shows a message instead of the last range's numbers.
  const stats = useLoad(
    () => (reversed ? Promise.resolve([]) : api.get<WordDayStats[]>(`/admin/stats?from=${from}&to=${to}`)),
    [from, to],
  );

  const words = useMemo(() => byWord(stats.data ?? []), [stats.data]);
  const days = useMemo(() => byDay(stats.data ?? []), [stats.data]);

  const totals = useMemo(() => {
    const t = { attempts: 0, valid: 0, invalid: 0 };
    for (const r of stats.data ?? []) {
      t.attempts += r.attempts;
      t.valid += r.valid;
      t.invalid += r.invalid;
    }
    return t;
  }, [stats.data]);
  const unfairWords = words.filter((w) => w.flagged).length;

  const shownWords = show === 'flagged' ? words.filter((w) => w.flagged) : words;
  const shownDays = show === 'flagged' ? days.filter((d) => d.flagged > 0) : days;
  const nothing = view === 'word' ? shownWords.length === 0 : shownDays.length === 0;

  return (
    <section>
      <PageHeader
        title="Stats"
        sub={`Red: under ${pct(LOW_PASS)} of photos pass, with at least ${MIN_ATTEMPTS} attempts. That word may be unfair: try a few photos of it yourself, lower its threshold, or retire it.`}
      >
        <label className="field">
          From <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </label>
        <label className="field">
          To <input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </label>
      </PageHeader>
      {reversed && <p className="error">"From" must be on or before "To".</p>}
      {stats.error && <p className="error">{stats.error}</p>}

      {stats.data && !reversed && (
        <Tiles>
          <Tile label="Attempts" value={totals.attempts} />
          <Tile label="Finds" value={totals.valid} />
          <Tile label="Overall pass rate" value={pct(passOf(totals.valid, totals.invalid))} />
          <Tile label="Words needing a look" value={unfairWords} tone={unfairWords ? 'bad' : undefined} />
        </Tiles>
      )}

      <div className="stats-bar">
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            ['word', 'By word'],
            ['day', 'By day'],
          ]}
        />
        <Segmented
          label="Show"
          value={show}
          onChange={setShow}
          options={[
            ['all', 'All'],
            ['flagged', 'Needs a look'],
          ]}
        />
      </div>

      {stats.data && !reversed && nothing && (
        <p className="empty-state">{show === 'flagged' ? 'No word looks unfair in this range.' : 'No words were played in this range.'}</p>
      )}

      {view === 'word' && shownWords.length > 0 && <WordTable words={shownWords} />}
      {view === 'day' && (
        <div className="day-list">
          {shownDays.map((d) => (
            <DayCard key={d.date} day={d} />
          ))}
        </div>
      )}
    </section>
  );
}

function WordTable({ words }: { words: WordTotal[] }) {
  return (
    <div className="card table-wrap">
      <table className="day-table">
        <thead>
          <tr>
            <th>Level</th>
            <th>Word</th>
            <th className="num" title="How many times a region had it as one of its words of the day">
              Played
            </th>
            <th className="num">Attempts</th>
            <th className="num">Finds</th>
            <th className="num">Rejected</th>
            <th className="num">Pass</th>
            <th className="num" title="Average checker score of rejected photos: close to the threshold means maybe too strict">
              Avg. rejected
            </th>
          </tr>
        </thead>
        <tbody>
          {words.map((w) => (
            <tr key={w.wordId} className={w.flagged ? 'flagged' : ''}>
              <td>
                <span className={`pill ${w.difficulty}`}>{LEVEL[w.difficulty]}</span>
              </td>
              <td className="nowrap">
                <strong>{w.label}</strong>
              </td>
              <td className="num">{w.played}</td>
              <td className="num">{w.attempts}</td>
              <td className="num">{w.valid}</td>
              <td className="num">{w.invalid}</td>
              <td className={`num ${w.flagged ? 'bad' : ''}`}>{pct(w.passRate)}</td>
              <td className="num">{w.avgInvalidConfidence ?? '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DayCard({ day: d }: { day: Day }) {
  const active = d.regions.filter((r) => r.attempts > 0);
  const quiet = d.regions.filter((r) => r.attempts === 0);
  return (
    <article className={`card day-card ${d.flagged ? 'flagged' : ''}`}>
      <header className="day-head">
        <strong>{formatDay(d.date)}</strong>
        <span className="pill">{d.attempts} attempts</span>
        <span className="pill ok">{d.valid} finds</span>
        <span className="pill">{pct(passOf(d.valid, d.invalid))} pass</span>
        {d.flagged > 0 && <span className="pill bad">{d.flagged} needs a look</span>}
      </header>
      {active.length > 0 && (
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
              {active.map((region) => (
                <Fragment key={region.wave}>
                  <tr className="region-row">
                    <td colSpan={8} title={region.utc}>
                      {region.places} <span className="muted">· Group {region.slot}</span>
                    </td>
                  </tr>
                  {region.rows.map((r) => (
                      <tr key={r.difficulty} className={flagged(r) ? 'flagged' : ''}>
                        <td>
                          <span className={`pill ${r.difficulty}`}>{LEVEL[r.difficulty]}</span>
                        </td>
                        <td className="nowrap">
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
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {quiet.length > 0 && (
        <p className="muted quiet-regions">
          No photos from: {quiet.map((r) => r.places).join(' · ')}
        </p>
      )}
    </article>
  );
}
