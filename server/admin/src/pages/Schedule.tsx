import { useMemo, useState } from 'react';

import { api } from '../api';
import { PageHeader } from '../components/PageHeader';
import { addMonths, formatDay, message, useLoad, gameToday } from '../hooks';
import { DIFFICULTIES, LEVEL, type AdminWord, type Difficulty, type MonthSchedule } from '../types';

export function Schedule() {
  const [month, setMonth] = useState(() => gameToday().slice(0, 7));
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const schedule = useLoad(() => api.get<MonthSchedule>(`/admin/schedule?month=${month}`), [month]);
  const words = useLoad(() => api.get<AdminWord[]>('/admin/words'), []);

  // Words that can be picked for a day: the enabled ones.
  const choices = useMemo(() => {
    const by: Record<Difficulty, AdminWord[]> = { easy: [], medium: [], hard: [], expert: [] };
    for (const w of words.data ?? []) if (w.enabled) by[w.difficulty].push(w);
    return by;
  }, [words.data]);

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

  const data = schedule.data;
  const empty = data ? data.slots.reduce((n, s) => n + DIFFICULTIES.filter((k) => !s.words[k]).length, 0) : 0;
  const today = gameToday();

  return (
    <section>
      <PageHeader
        title="Schedule"
        sub="Players get their words around local noon. Each region plays the month's groups in its own order, so a group plays on a different day in each region. A group is locked once any region has had it. Filling never changes a planned word; it picks enabled words, spreading repeats as far apart as possible."
      >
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
      {notice && <p className="notice">{notice}</p>}
      {(error || schedule.error) && <p className="error">{error ?? schedule.error}</p>}

      {data && (
        <div className="day-grid">
          {data.slots.map((group) => {
            // Days starting 12:00 UTC play group N on day N.
            const playing = month === today.slice(0, 7) && group.slot === Number(today.slice(8));
            const locked = group.locked;
            const missing = DIFFICULTIES.filter((d) => !group.words[d]).length;
            return (
              <article key={group.slot} className={`card day-card ${playing ? 'today' : locked ? 'past' : ''}`}>
                <header className="day-head">
                  <strong>Group {group.slot}</strong>
                  {playing && <span className="pill warn">today at 12:00 UTC</span>}
                  {missing > 0 && <span className="pill bad">{missing} empty</span>}
                  {locked && !playing && <span className="muted">locked</span>}
                </header>
                <p className="muted day-plays">
                  First played {formatDay(group.firstPlay)} · {group.plays.map((p) => `${p.region} ${formatDay(p.date)}`).join(' · ')}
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
                            onChange={(e) => e.target.value && change(group.slot, d, e.target.value)}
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
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
