import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';

import { api } from '../api';
import { PageHeader } from '../components/PageHeader';
import { Segmented } from '../components/Segmented';
import { addMonths, formatDay, message, useLoad, gameToday } from '../hooks';
import { DIFFICULTIES, LEVEL, type AdminWord, type Difficulty, type MonthSchedule, type ScheduleSlot } from '../types';

type Filter = 'all' | 'open' | 'locked';
const FILTERS = [
  ['all', 'All groups'],
  ['open', 'Editable'],
  ['locked', 'Locked'],
] as const;

const isMonth = (v: string | null): v is string => !!v && /^\d{4}-\d{2}$/.test(v);

const scrollToGroup = (slot: number) => document.getElementById(`group-${slot}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });

/** "Japan, Korea · India, Pakistan" for the regions playing a group today. */
const playingWhere = (g: ScheduleSlot) =>
  g.plays
    .filter((p) => p.now)
    .map((p) => p.places)
    .join(' · ');

export function Schedule() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const month = isMonth(params.get('month')) ? params.get('month')! : gameToday().slice(0, 7);
  const setMonth = (m: string) => setParams({ month: m }, { replace: true });

  const [filter, setFilter] = useState<Filter>('all');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const schedule = useLoad(() => api.get<MonthSchedule>(`/admin/schedule?month=${month}`), [month]);
  const words = useLoad(() => api.get<AdminWord[]>('/admin/words'), []);

  // Words that can be picked for a group: the enabled ones.
  const choices = useMemo(() => {
    const by: Record<Difficulty, AdminWord[]> = { easy: [], medium: [], hard: [], expert: [] };
    for (const w of words.data ?? []) if (w.enabled) by[w.difficulty].push(w);
    return by;
  }, [words.data]);

  const data = schedule.data;

  // Coming from the Dashboard's "Group N" link: scroll to that group once it's loaded.
  useEffect(() => {
    const m = /^#group-(\d+)$/.exec(location.hash);
    if (data && m) scrollToGroup(Number(m[1]));
  }, [data, location.hash]);

  async function act(run: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await run());
      await Promise.all([schedule.reload(), words.reload()]);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  const fill = () =>
    act(async () => {
      const res = await api.post<{ filled: number }>('/admin/schedule', { month });
      return res.filled ? `Planned ${res.filled} empty place(s).` : 'Every group of this month is already planned.';
    });

  const change = (slot: number, difficulty: Difficulty, wordId: string) =>
    act(async () => {
      await api.put(`/admin/schedule/${month}/${slot}/${difficulty}`, { wordId });
      return null;
    });

  const empty = data ? data.slots.reduce((n, s) => n + DIFFICULTIES.filter((k) => !s.words[k]).length, 0) : 0;
  const playing = data?.slots.filter((g) => g.playingNow > 0) ?? [];
  const shown = data?.slots.filter((g) => filter === 'all' || (filter === 'locked' ? g.locked : !g.locked)) ?? [];

  return (
    <section>
      <PageHeader title="Schedule" sub="Plan each month's word groups. Players get them around their local noon.">
        <div className="month-picker">
          <button className="icon" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month">
            ‹
          </button>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
          <button className="icon" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">
            ›
          </button>
        </div>
        <button className="primary" disabled={busy || !data || empty === 0} onClick={fill}>
          Fill {empty || ''} empty place{empty === 1 ? '' : 's'}
        </button>
      </PageHeader>

      <div className="card how-box">
        <strong>How it works</strong>
        <ul>
          <li>
            A month has one <b>group</b> per day (Group 1 to Group {data?.slots.length ?? 31}). A group is the 4 words players hunt
            on a day: {DIFFICULTIES.map((d) => LEVEL[d]).join(', ')}.
          </li>
          <li>
            Every region plays every group once during the month, each on a different day, so a word seen in Tokyo reaches
            London days later. Open “When each region plays it” on a group to see the dates.
          </li>
          <li>
            A group is <b>locked</b> as soon as the first region has started playing it. Until then you can change its words.
            “Fill” plans the empty places with enabled words and never changes a word you planned. A group nobody planned gets its
            words picked when the first player opens the app.
          </li>
        </ul>
      </div>

      {notice && <p className="notice">{notice}</p>}
      {(error || schedule.error) && <p className="error">{error ?? schedule.error}</p>}

      {playing.length > 0 && (
        <>
          <h2 className="section-title">Playing right now</h2>
          <div className="playing-strip">
            {playing.map((g) => (
              <button key={g.slot} type="button" className="card playing-chip" onClick={() => scrollToGroup(g.slot)}>
                <strong>Group {g.slot}</strong>
                <span className="muted">{playingWhere(g)}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {data && (
        <>
          <div className="schedule-bar">
            <h2 className="section-title">Groups of {new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2>
            <Segmented label="Show" value={filter} options={FILTERS} onChange={setFilter} />
          </div>
          {shown.length === 0 && <p className="empty-state">No {filter === 'locked' ? 'locked' : 'editable'} groups in this month.</p>}
          <div className="day-grid">
            {shown.map((group) => (
              <GroupCard key={group.slot} group={group} busy={busy} choices={choices} onChange={change} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function GroupCard({
  group,
  busy,
  choices,
  onChange,
}: {
  group: ScheduleSlot;
  busy: boolean;
  choices: Record<Difficulty, AdminWord[]>;
  onChange: (slot: number, difficulty: Difficulty, wordId: string) => void;
}) {
  const { locked, playingNow } = group;
  const missing = DIFFICULTIES.filter((d) => !group.words[d]).length;
  const byDate = [...group.plays].sort((a, b) => a.date.localeCompare(b.date) || a.wave - b.wave);
  const span = `${formatDay(group.firstPlay)} – ${formatDay(group.lastPlay)}`;

  return (
    <article id={`group-${group.slot}`} className={`card day-card ${playingNow ? 'today' : locked ? 'past' : ''}`}>
      <header className="day-head">
        <strong>Group {group.slot}</strong>
        {missing > 0 && <span className="pill bad">{missing} empty</span>}
        {playingNow > 0 ? (
          <span className="pill warn">
            Playing now in {playingNow} region{playingNow === 1 ? '' : 's'}
          </span>
        ) : locked ? (
          <span className="pill">Locked</span>
        ) : (
          <span className="pill ok">Editable</span>
        )}
      </header>
      <p className="muted day-plays">
        Plays {span}
      </p>
      <div className="day-rows">
        {DIFFICULTIES.map((d) => {
          const current = group.words[d];
          const options = choices[d];
          const unknown = current && !options.some((w) => w.id === current.wordId);
          return (
            <div key={d} className="day-row">
              <span className={`pill ${d}`}>{LEVEL[d]}</span>
              {locked ? (
                <span className="day-word">{current?.label ?? <span className="muted">–</span>}</span>
              ) : (
                <select
                  disabled={busy}
                  value={current?.wordId ?? ''}
                  className={current ? '' : 'empty'}
                  aria-label={`${LEVEL[d]} word of group ${group.slot}`}
                  onChange={(e) => e.target.value && onChange(group.slot, d, e.target.value)}
                >
                  {!current && <option value="">– empty –</option>}
                  {unknown && <option value={current.wordId}>{current.label} (retired/unknown)</option>}
                  {options.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          );
        })}
      </div>
      <details className="group-plays">
        <summary>When each region plays it</summary>
        <ul>
          {byDate.map((p) => (
            <li key={p.wave} className={p.now ? 'now' : ''} title={`${p.utc} · day starts ${p.startsUtc}`}>
              <span className="nowrap">{formatDay(p.date)}</span>
              <span>
                {p.places}
                {p.now && <span className="pill warn">today</span>}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </article>
  );
}
