import { useCallback, useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';

import { api, CHANGED_EVENT, checkToken, signOut, token } from './api';
import { Icons } from './components/Icons';
import { Logo } from './components/Logo';
import { message, useAutoRefresh } from './hooks';
import { Bugs } from './pages/Bugs';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { Moderation } from './pages/Moderation';
import { Player } from './pages/Player';
import { Players } from './pages/Players';
import { Schedule } from './pages/Schedule';
import { Stats } from './pages/Stats';
import { Words } from './pages/Words';
import type { Summary } from './types';

const PAGES = [
  { path: '/', label: 'Dashboard', icon: Icons.dashboard, end: true },
  { path: '/moderation', label: 'Moderation', icon: Icons.moderation, badge: (s: Summary) => s.openReports },
  { path: '/players', label: 'Players', icon: Icons.players },
  { path: '/bugs', label: 'Bugs', icon: Icons.bugs, badge: (s: Summary) => s.openBugs },
  { path: '/schedule', label: 'Schedule', icon: Icons.schedule },
  { path: '/words', label: 'Words', icon: Icons.words },
  { path: '/stats', label: 'Stats', icon: Icons.stats },
];

export function App() {
  const [state, setState] = useState<'checking' | 'in' | 'out'>(token.get() ? 'checking' : 'out');
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (state !== 'checking') return;
    checkToken()
      .then((ok) => {
        if (!ok) token.clear();
        setState(ok ? 'in' : 'out');
      })
      .catch((e) => {
        setError(message(e));
        setState('out');
      });
  }, [state]);

  if (state === 'checking') {
    return (
      <div className="splash" aria-label="Checking…">
        <Logo size={64} />
      </div>
    );
  }
  if (state === 'out') {
    return (
      <Login
        initialError={error}
        onSignedIn={() => {
          setError(null);
          setState('in');
          navigate('/');
        }}
      />
    );
  }
  return <Shell onSignOut={() => void signOut().then(() => setState('out'))} />;
}

function Shell({ onSignOut }: { onSignOut: () => void }) {
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => setDrawer(false), [location.pathname]);

  // Badge counts: fresh on every page change, after every change an admin makes, every minute and when
  // you come back to the tab.
  const loadSummary = useCallback(
    () =>
      void api
        .get<Summary>('/admin/summary')
        .then(setSummary)
        .catch(() => setSummary(null)),
    [],
  );
  useEffect(() => {
    loadSummary();
    window.addEventListener(CHANGED_EVENT, loadSummary);
    return () => window.removeEventListener(CHANGED_EVENT, loadSummary);
  }, [location.pathname, loadSummary]);
  useAutoRefresh(loadSummary);

  return (
    <div className={`app ${drawer ? 'drawer-open' : ''}`}>
      <div className="mobile-bar">
        <NavLink to="/" className="brand">
          <Logo size={32} />
          <strong>Admin</strong>
        </NavLink>
        <button className="icon" aria-label="Menu" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>
          <Icons.menu />
        </button>
      </div>
      <div className="scrim" onClick={() => setDrawer(false)} />

      <aside className="sidebar">
        <NavLink to="/" className="brand">
          <Logo size={42} />
          <div>
            <strong>Eyes Peeled</strong>
            <span>Admin</span>
          </div>
        </NavLink>
        <nav className="nav">
          {PAGES.map(({ path, label, icon: Icon, end, badge }) => {
            const n = summary && badge ? badge(summary) : 0;
            return (
              <NavLink key={path} to={path} end={end}>
                <Icon />
                {label}
                {n > 0 && (
                  <span className="nav-badge" aria-label={`${n} open`}>
                    {n > 99 ? '99+' : n}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          <button className="link" onClick={onSignOut}>
            <Icons.signOut />
            Sign out
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="page">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/moderation" element={<Moderation />} />
            <Route path="/players" element={<Players />} />
            <Route path="/players/:id" element={<Player />} />
            <Route path="/bugs" element={<Bugs />} />
            <Route path="/schedule" element={<Schedule />} />
            <Route path="/words" element={<Words />} />
            <Route path="/stats" element={<Stats />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}
