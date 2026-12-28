import { Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { DataStatus } from './pages/DataStatus';
import { Factions } from './pages/Factions';
import { Overview } from './pages/Overview';
import { PlayerCard } from './pages/PlayerCard';
import { Players } from './pages/Players';

/** Неизвестный адрес: экран внутри Layout, чтобы навигация оставалась доступна. */
function NotFound() {
  return <section className="card">Страница не найдена</section>;
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Overview />} />
        <Route path="/factions" element={<Factions />} />
        <Route path="/players" element={<Players />} />
        <Route path="/players/:id" element={<PlayerCard />} />
        <Route path="/data" element={<DataStatus />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
