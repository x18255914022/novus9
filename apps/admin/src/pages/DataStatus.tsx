import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { ago, date, dateTime, num } from '../format';
import { dashboardErrorMessage, resetDashboardStatus, useDashboardStatus } from '../labels';
import { sanitizeFullFlag, toNumber } from '../sanitize';
import { buildSegmentLabels, sanitizeSegments, segmentLabel } from '../segments';
import type { SegmentsResponse } from '../types';

const DAY_MS = 86_400_000;

/**
 * Состояние сезона по-русски: сервер отдаёт английский код.
 * Неизвестный код показываем как есть — выдумывать состояние нельзя.
 */
function seasonStateLabel(state: string): string {
  if (state === 'pending') return 'ожидает';
  if (state === 'active') return 'идёт';
  if (state === 'ended') return 'завершён';
  return state;
}

/** Строка таблицы сегментов: код сегмента и число игроков. */
interface SegmentRow {
  id: string;
  count: number;
}

/** Сегменты: последняя удачная загрузка и ошибка последней попытки. */
interface LoadedSegments {
  rows: SegmentsResponse['segments'];
  error: string | null;
}

export function DataStatus() {
  // Статус берём из общего кэша: страница не должна шлёт второй запрос /api/status.
  const { status, error } = useDashboardStatus();
  const [segments, setSegments] = useState<LoadedSegments>({ rows: [], error: null });
  const [busy, setBusy] = useState(false);
  /** Ошибка ручного обновления: показывается рядом с кнопкой, таблицу состояния не стирает. */
  const [refreshError, setRefreshError] = useState<string | null>(null);
  /** Успешное ручное обновление: вид снимка, которым оно закончилось (null — вид неизвестен). */
  const [refreshFull, setRefreshFull] = useState<boolean | null>(null);

  /** Список сегментов с подписями: при сбое остаются последние удачные строки. */
  const loadSegments = (): void => {
    api
      .segments()
      .then((value) => {
        setSegments({ rows: sanitizeSegments(value?.segments), error: null });
      })
      .catch((cause: unknown) => {
        setSegments((previous) => ({
          rows: previous.rows,
          error: dashboardErrorMessage(cause, 'не удалось получить список сегментов')
        }));
      });
  };

  useEffect(() => {
    loadSegments();
  }, []);

  const segmentLabels = useMemo(() => buildSegmentLabels(segments.rows), [segments.rows]);

  /** Коды сегментов с числами из общего кэша: запасной источник, если /api/segments не ответил. */
  const fallbackSegments = useMemo<SegmentRow[]>(
    () => Object.entries(status?.segments ?? {}).map(([id, count]) => ({ id, count: toNumber(count) })),
    [status]
  );

  const segmentRows: SegmentRow[] = segments.rows.length > 0 ? segments.rows : fallbackSegments;

  const refresh = async (): Promise<void> => {
    setBusy(true);
    setRefreshError(null);
    setRefreshFull(null);
    try {
      const result = await api.refresh();
      // Сервер отвечает 200 даже при сбое синхронизации: причина лежит в sync.lastError.
      const failure = typeof result?.sync?.lastError === 'string' ? result.sync.lastError.trim() : '';
      if (failure !== '') {
        setRefreshError(`Обновление не удалось: ${failure}`);
      } else {
        // Честно говорим, каким снимком обновление закончилось: полным или инкрементальным.
        // Поля full в ответе может не быть (расхождение версий) — тогда вид снимка неизвестен:
        // «инкрементально» утверждать нельзя, и бейдж вида снимка не показывается.
        setRefreshFull(sanitizeFullFlag(result?.full));
      }
      // Ответ получен — зеркало могло измениться: общий кэш сбрасываем, чтобы шапка и страница
      // показали свежее состояние. Запрос уходит один раз, ответ получают все подписчики.
      resetDashboardStatus();
      // Размеры сегментов считаются по зеркалу: после обновления их тоже перечитываем.
      loadSegments();
    } catch (cause: unknown) {
      setRefreshError(`Обновление не удалось: ${dashboardErrorMessage(cause, 'причина неизвестна')}`);
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>Данные</h2>
        <div className="row">
          {refreshError ? <span className="badge danger">{refreshError}</span> : null}
          {refreshFull !== null ? (
            <span className="badge">
              Обновление выполнено: {refreshFull ? 'полный снимок' : 'инкрементально'}
            </span>
          ) : null}
          <button type="button" className="button" onClick={() => void refresh()} disabled={busy}>
            {busy ? 'Обновляю…' : 'Обновить сейчас'}
          </button>
        </div>
      </div>
      {error ? <p className="badge danger">{error}</p> : null}
    </section>
  );

  if (!status) {
    return (
      <>
        {header}
        <section className="card">
          {error ? (
            <p className="muted">Состояние данных недоступно. Обновите страницу — запрос повторится.</p>
          ) : (
            'Загрузка…'
          )}
        </section>
      </>
    );
  }

  // Состояние игры читаем безопасно: ответ без season или chipwars не должен ронять страницу.
  const seasonState = status.game?.season?.state;
  const season =
    typeof seasonState === 'string' && seasonState !== ''
      ? `${seasonStateLabel(seasonState)}, старт ${date(status.game?.season?.startedAt ?? 0)}`
      : '—';
  const chipwars = status.game ? num(status.game.chipwars?.length ?? 0) : '—';
  const lastError = status.sync.lastError
    ? `${status.sync.lastError} ${dateTime(status.sync.lastErrorAt)}`
    : '—';
  const historySince =
    status.sync.historySince === null ? '—' : date(status.sync.historySince * DAY_MS);

  return (
    <>
      {header}

      <section className="card">
        <h3>Состояние зеркала</h3>
        {error ? (
          <p className="note">Показаны последние известные данные: свежий ответ статуса получить не удалось.</p>
        ) : null}
        {status.estimated ? <p className="note">Метрики оценочные: истории в зеркале меньше 30 дней</p> : null}
        <table>
          <caption className="visually-hidden">Состояние синхронизации зеркала данных</caption>
          <tbody>
            <tr>
              <td className="left">Последняя синхронизация</td>
              <td>
                {dateTime(status.sync.lastSyncAt)} <span className="muted">({ago(status.sync.lastSyncAt)})</span>
              </td>
            </tr>
            <tr>
              <td className="left">Полный снимок</td>
              <td>{dateTime(status.sync.lastFullSyncAt)}</td>
            </tr>
            <tr>
              <td className="left">Игроков в зеркале</td>
              <td>{num(status.sync.players)}</td>
            </tr>
            <tr>
              <td className="left">История с</td>
              <td>
                {historySince} <span className="muted">({num(status.historyDays)} дн)</span>
              </td>
            </tr>
            <tr>
              <td className="left">Метрики скорости</td>
              <td>
                {status.estimated ? 'оценка: истории пока меньше 30 дней' : 'точные: окно 30 дней закрыто'}
              </td>
            </tr>
            <tr>
              <td className="left">Последняя ошибка</td>
              <td>{lastError}</td>
            </tr>
            <tr>
              <td className="left">Сезон</td>
              <td>{season}</td>
            </tr>
            <tr>
              <td className="left">Чип-войн проведено</td>
              <td>{chipwars}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="card">
        <h3>Сегменты</h3>
        {segments.error ? (
          <p className="note">Список сегментов не загрузился: {segments.error}. Ниже — коды сегментов из зеркала.</p>
        ) : null}
        <table>
          <caption className="visually-hidden">Размеры сегментов игроков</caption>
          <thead>
            <tr>
              <th scope="col" className="left">
                Сегмент
              </th>
              <th scope="col">Игроков</th>
            </tr>
          </thead>
          <tbody>
            {segmentRows.map((row) => (
              <tr key={row.id}>
                <td className="left">{segmentLabel(row.id, segmentLabels)}</td>
                <td>{num(row.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {segmentRows.length === 0 ? <p className="muted">Сегменты в зеркале не найдены.</p> : null}
      </section>
    </>
  );
}
