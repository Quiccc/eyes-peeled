import { Link } from 'react-router';

import { api } from '../api';
import { PageHeader } from '../components/PageHeader';
import { Tile, Tiles } from '../components/Tile';
import { formatDay, pct, useLoad } from '../hooks';
import { DIFFICULTIES, LEVEL, type Summary } from '../types';

/** Apple expects reports handled within 24 hours; the card turns red at 20. */
const LATE_HOURS = 20;

const hoursSince = (iso: string) => (Date.now() - new Date(iso).getTime()) / 3_600_000;
const age = (iso: string) => {
  const h = hoursSince(iso);
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} days`;
};

/** What needs doing now, today's words, and how the last week went. */
export function Dashboard() {
  const { data: s, error } = useLoad(() => api.get<Summary>('/admin/summary'), []);

  return (
    <section>
      <PageHeader title="Dashboard" sub="What needs your attention, today's words, and the last 7 days." />
      {error && <p className="error">{error}</p>}
      {s && <Body s={s} />}
    </section>
  );
}

function Body({ s }: { s: Summary }) {
  const late = s.oldestOpenReportAt !== null && hoursSince(s.oldestOpenReportAt) >= LATE_HOURS;
  // A wave playing a group with an empty place right now: its words get picked when its first player opens the app.
  const missingToday = s.today.waves.some((w) => DIFFICULTIES.some((d) => !w.words[d]));

  return (
    <>
      <h2 className="section-title">Needs attention</h2>
      <div className="attention">
        <Link to="/moderation" className={`card alert-card ${late ? 'bad' : s.openReports ? '' : 'calm'}`}>
          <span className="tile-label">Open reports</span>
          <span className="big">{s.openReports}</span>
          <span className={late ? '' : 'muted'}>
            {s.oldestOpenReportAt ? `Oldest is ${age(s.oldestOpenReportAt)} old · handle within 24 h` : 'All caught up'}
          </span>
        </Link>
        <Link to="/bugs" className={`card alert-card ${s.openBugs ? '' : 'calm'}`}>
          <span className="tile-label">Open bug reports</span>
          <span className="big">{s.openBugs}</span>
          <span className="muted">{s.openBugs ? 'Reported from the app' : 'Nothing reported'}</span>
        </Link>
        <Link to="/schedule" className={`card alert-card ${missingToday ? 'bad' : s.emptySlots ? '' : 'calm'}`}>
          <span className="tile-label">Empty word slots</span>
          <span className="big">{s.emptySlots}</span>
          <span className={missingToday ? '' : 'muted'}>
            {missingToday ? 'Some regions play an unplanned group today: words get picked automatically' : `In the next 14 days${s.emptySlots ? ' · auto-filled daily, or fill them now' : ''}`}
          </span>
        </Link>
      </div>

      <h2 className="section-title">
        Today around the world <span className="muted">· each region plays its own group, from local noon</span>
      </h2>
      <div className="card table-wrap">
        <table className="today-table">
          <thead>
            <tr>
              <th>Region</th>
              <th>Day</th>
              <th>Group</th>
              {DIFFICULTIES.map((d) => (
                <th key={d}>
                  <span className={`pill ${d}`}>{LEVEL[d]}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.today.waves.map((w) => (
              <tr key={w.wave}>
                <td>
                  <strong>{w.places}</strong>
                  <div className="muted small" title={`This region's game day starts at ${w.startsUtc}`}>
                    {w.utc} · starts {w.startsUtc}
                  </div>
                </td>
                <td className="nowrap">{formatDay(w.date)}</td>
                <td className="nowrap">
                  <Link to={`/schedule?month=${w.date.slice(0, 7)}#group-${w.slot}`}>Group {w.slot}</Link>
                </td>
                {DIFFICULTIES.map((d) => (
                  <td key={d} className="today-word">
                    {w.words[d] ? (
                      <span className="word">{w.words[d]}</span>
                    ) : (
                      <span className="bad" title="Picked automatically when this region's first player opens the app">
                        Not planned
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="section-title">Last 7 days</h2>
      <Tiles>
        <Tile label="Photos" value={s.last7.attempts} />
        <Tile label="Finds" value={s.last7.finds} hint={`${s.last7.finders} players found something`} />
        <Tile label="Pass rate" value={pct(s.last7.passRate)} />
        <Tile label="New players" value={s.players.newLast7} />
      </Tiles>

      <h2 className="section-title">Players</h2>
      <Tiles>
        <Tile label="Total" value={s.players.total} />
        <Tile label="Premium" value={s.players.premium} />
        <Tile label="Banned" value={s.players.banned} tone={s.players.banned ? 'bad' : undefined} />
      </Tiles>
    </>
  );
}
