import { Link } from 'react-router';

import { api } from '../api';
import { PageHeader } from '../components/PageHeader';
import { Tile, Tiles } from '../components/Tile';
import { pct, useLoad } from '../hooks';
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
  const scheduled = DIFFICULTIES.filter((d) => s.today.words[d]).length;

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
        <Link to="/schedule" className={`card alert-card ${s.emptySlots ? (scheduled < DIFFICULTIES.length ? 'bad' : '') : 'calm'}`}>
          <span className="tile-label">Empty word slots</span>
          <span className="big">{s.emptySlots}</span>
          <span className="muted">In the next 14 days{s.emptySlots ? ' · auto-filled daily, or fill them now' : ''}</span>
        </Link>
      </div>

      <h2 className="section-title">
        Today's words <span className="muted">· {s.today.date}</span>
      </h2>
      <div className="today-words">
        {DIFFICULTIES.map((d) => (
          <div key={d} className="card word-chip">
            <span className={`pill ${d}`}>{LEVEL[d]}</span>
            <strong>{s.today.words[d] ?? <span className="bad">Not scheduled</span>}</strong>
          </div>
        ))}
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
