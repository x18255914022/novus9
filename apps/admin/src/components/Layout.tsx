import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ErrorBoundary } from '../ErrorBoundary';
import { ago } from '../format';
import { useDashboardStatus } from '../labels';

const TABS = [
  { to: '/', label: 'Обзор', end: true },
  { to: '/factions', label: 'Фракции', end: false },
  { to: '/players', label: 'Игроки', end: false },
  { to: '/data', label: 'Данные', end: false }
];

export function Layout() {
  // Статус берём из общего кэша: /api/status уходит один раз за жизнь страницы.
  const { status, error } = useDashboardStatus();
  // Маршрут вместе с query-строкой — ключ сброса границы ошибок: и переход на
  // другую вкладку, и смена фильтра возвращают содержимое страницы, если та падала.
  const location = useLocation();

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">Новус-9 · админ-дашборд</div>
        <nav className="tabs">
          {TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) => (isActive ? 'tab active' : 'tab')}
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
        <div className="sync">
          {error ? <span className="badge danger">{error}</span> : null}
          {status ? (
            <span className="badge">
              обновлено {ago(status.sync.lastSyncAt)} · игроков {status.sync.players}
              {/* При ошибке статус — прежний: данные прошлого запроса нельзя выдавать за текущие. */}
              {error ? ' · прежние данные' : null}
            </span>
          ) : null}
        </div>
      </header>
      <main className="content">
        {/* Граница вокруг содержимого: упавшая страница не уносит шапку с навигацией. */}
        <ErrorBoundary resetKey={`${location.pathname}${location.search}`}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
