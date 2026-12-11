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
      return res.filled ? `Planned ${res.filled} empty slot(s).` : 'Every day from today on is already planned.';
    });

  const change = (date: string, difficulty: Difficulty, wordId: string) =>
    act(async () => {
      await api.put(`/admin/schedule/${date}/${difficulty}`, { wordId });
      return null;
    });

  const data = schedule.data;
  const empty = data
    ? data.days.filter((d) => d.date >= data.today).reduce((n, d) => n + DIFFICULTIES.filter((k) => !d.words[k]).length, 0)
    : 0;

  return (
    <section>
      <PageHeader
        title="Schedule"
        sub="Days roll over at 12:00 UTC. Today and past days are locked. Filling never changes a planned day; it picks enabled words, spreading repeats as far apart as possible."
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
          Fill {empty || ''} empty slot{empty === 1 ? '' : 's'}
        </button>
      </PageHeader>
      {notice && <p className="notice">{notice}</p>}
      {(error || schedule.error) && <p className="error">{error ?? schedule.error}</p>}

      {data && (
        <div className="day-grid">
          {data.days.map((day) => {
            const isToday = day.date === data.today;
            const locked = day.date <= data.today;
            const missing = DIFFICULTIES.filter((d) => !day.words[d]).length;
            return (
              <article key={day.date} className={`card day-card ${isToday ? 'today' : locked ? 'past' : ''}`}>
                <header className="day-head">
                  <strong>{formatDay(day.date)}</strong>
                  {isToday && <span className="pill warn">today</span>}
                  {!locked && missing > 0 && <span className="pill bad">{missing} empty</span>}
                  {locked && !isToday && <span className="muted">locked</span>}
                </header>
                <div className="day-rows">
                  {DIFFICULTIES.map((d) => {
                    const current = day.words[d];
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
                            aria-label={`${LEVEL[d]} word for ${day.date}`}
                            onChange={(e) => e.target.value && change(day.date, d, e.target.value)}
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
