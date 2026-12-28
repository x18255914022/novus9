import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { sanitizeFactionDetail, sanitizeFactionList } from '../factions';
import { num, shortDate } from '../format';
import { dashboardErrorMessage, factionLabel, useFactionNames } from '../labels';
import { buildSegmentLabels, sanitizeSegments, segmentLabel } from '../segments';
import { CHART_COLORS } from '../theme';
import type { FactionDetailResponse, FactionSummary, SegmentsResponse } from '../types';

/** Ответ списка фракций: данные, ошибка загрузки или признак неполного ответа. */
interface LoadedList {
  data: FactionSummary[] | null;
  error: string | null;
  incomplete: boolean;
}

/**
 * Ответ деталей фракции: код запрошенной фракции и данные.
 * Код в состоянии нужен, чтобы детали прошлой фракции не выдавались за текущие.
 */
interface LoadedDetail {
  faction: string;
  data: FactionDetailResponse | null;
  error: string | null;
  incomplete: boolean;
}

/** Код фракции из якоря адреса: «#crystal» → «crystal». */
function decodeFaction(hash: string): string {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (raw === '') return '';
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

/**
 * Сводка по остаткам за период: последнее значение с датой и максимум с датой.
 * Котёл и очки сезона — остатки, а не потоки: котёл копится из взносов и обнуляется
 * на ЧВ, очки сезона накапливаются. Сумма дневных остатков доменного смысла не имеет.
 */
function timelineSummary(label: string, rows: { day: number; value: number; date: string }[]): string {
  if (rows.length === 0) return '';
  let last = rows[0];
  let peak = rows[0];
  for (const row of rows) {
    if (row.day > last.day) last = row;
    if (row.value > peak.value) peak = row;
  }
  // Дата точки может отсутствовать — тогда дата не печатается вовсе:
  // ни пустого «на  », ни пустых скобок.
  const lastDate = last.date ? shortDate(last.date) : '';
  const peakDate = peak.date ? shortDate(peak.date) : '';
  const lastPart = lastDate ? `на ${lastDate} — ` : '';
  const peakPart = peakDate ? ` (${peakDate})` : '';
  return `${label}: ${lastPart}${num(last.value)}; максимум ${num(peak.value)}${peakPart}`;
}

/** Оформление подсказки графика: цвета палитры игры, свои значения не заводим. */
const TOOLTIP_STYLE = {
  background: CHART_COLORS.surface,
  border: `1px solid ${CHART_COLORS.grid}`,
  borderRadius: 8,
  color: CHART_COLORS.ink
};

/** Оси и их деления: цветом палитры, а не дефолтным серым Recharts. */
const AXIS_LINE = { stroke: CHART_COLORS.grid };
const AXIS_TICK_LINE = { stroke: CHART_COLORS.grid };

export function Factions() {
  const location = useLocation();
  // Выбор фракции — из адреса: переход по ссылке обязан перезапрашивать детали.
  const factionCode = decodeFaction(location.hash);
  // Названия фракций — из общего словаря: те же слова, что на «Обзоре» и «Игроки».
  const factionNames = useFactionNames();
  const [list, setList] = useState<LoadedList | null>(null);
  const [detail, setDetail] = useState<LoadedDetail | null>(null);
  const [segments, setSegments] = useState<SegmentsResponse['segments']>([]);
  const [segmentsError, setSegmentsError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .factions()
      .then((value) => {
        if (!alive) return;
        const data = sanitizeFactionList(value);
        // Ответ без нужных полей — отдельное состояние: экран на нём не должен падать.
        setList({ data, error: null, incomplete: data === null });
      })
      .catch((cause: Error) => {
        if (!alive) return;
        setList({
          data: null,
          error: dashboardErrorMessage(cause, 'не удалось получить список фракций'),
          incomplete: false
        });
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (factionCode === '') {
      setDetail(null);
      return;
    }
    let alive = true;
    api
      .faction(factionCode)
      .then((value) => {
        if (!alive) return;
        const data = sanitizeFactionDetail(value);
        setDetail({ faction: factionCode, data, error: null, incomplete: data === null });
      })
      .catch((cause: Error) => {
        if (!alive) return;
        setDetail({
          faction: factionCode,
          data: null,
          error: dashboardErrorMessage(cause, 'не удалось получить детали фракции'),
          incomplete: false
        });
      });
    return () => {
      alive = false;
    };
  }, [factionCode]);

  useEffect(() => {
    let alive = true;
    api
      .segments()
      .then((value) => {
        if (!alive) return;
        setSegments(sanitizeSegments(value?.segments));
        setSegmentsError(null);
      })
      .catch((cause: Error) => {
        // Список фракций при этом остаётся рабочим: ошибку показываем рядом с топом.
        if (alive) setSegmentsError(dashboardErrorMessage(cause, 'не удалось получить подписи сегментов'));
      });
    return () => {
      alive = false;
    };
  }, []);

  // Подписи сегментов — из ответа сервера: серверные модули в клиенте не импортируем.
  const segmentLabels = useMemo(() => buildSegmentLabels(segments), [segments]);

  // Детали показываем только для той фракции, которая запрошена сейчас.
  const detailMatches = detail !== null && detail.faction === factionCode;
  const detailData = detailMatches ? detail?.data ?? null : null;
  const detailError = detailMatches ? detail?.error ?? null : null;
  const detailIncomplete = detailMatches && detail?.incomplete === true;

  const listError = list?.error ?? null;
  const listIncomplete = list?.incomplete === true;
  const factions = list?.data ?? null;
  // Таблица сравнения на экране есть только тогда, когда список загрузился и не пуст.
  const comparisonVisible = factions !== null && factions.length > 0;

  const factionTitle = factionLabel(factionNames, factionCode);
  const timeline = detailData?.potTimeline ?? [];
  const potSummary = timelineSummary(
    'Котёл',
    timeline.map((row) => ({ day: row.day, value: row.pot, date: row.date }))
  );
  const scoreSummary = timelineSummary(
    'Очки сезона',
    timeline.map((row) => ({ day: row.day, value: row.seasonScore, date: row.date }))
  );
  // Сводка одна и та же в видимом тексте и в aria-label графика.
  const timelineSummaries = `${potSummary}; ${scoreSummary}`;

  const drillRows = detailData?.drillDistribution ?? [];
  const drillTotal = drillRows.reduce((sum, row) => sum + row.count, 0);
  const topDrill = drillRows.reduce((best, row) => (row.count > best.count ? row : best), { drill: 0, count: 0 });
  const drillSummary =
    topDrill.count > 0
      ? `Всего игроков: ${num(drillTotal)}; больше всего на ${topDrill.drill} уровне бура — ${num(topDrill.count)}`
      : `Всего игроков: ${num(drillTotal)}`;

  return (
    <>
      <section className="card">
        <h2>Фракции</h2>
        {listError ? (
          <>
            <p className="badge danger">{listError}</p>
            <p className="muted">Список фракций не загрузился — сравнивать пока нечего.</p>
          </>
        ) : listIncomplete ? (
          <>
            <p className="badge danger">Ответ сервера неполный — список фракций не показан</p>
            <p className="muted">Обновите страницу — запрос повторится.</p>
          </>
        ) : !factions ? (
          <p className="muted">Загрузка…</p>
        ) : factions.length === 0 ? (
          <p className="muted">В зеркале нет фракций — сравнивать нечего.</p>
        ) : (
          <table>
            <caption className="visually-hidden">Сравнение фракций</caption>
            <thead>
              <tr>
                <th scope="col" className="left">
                  Фракция
                </th>
                <th scope="col">Игроки</th>
                <th scope="col">Активны за сутки</th>
                <th scope="col">Активны за 7 дней</th>
                <th scope="col">Добыто</th>
                <th scope="col">Сдано</th>
                <th scope="col">Вклад</th>
                <th scope="col">Котёл</th>
                <th scope="col">Очки сезона</th>
                <th scope="col">Бур-5</th>
                <th scope="col">Место</th>
                <th scope="col">Множитель</th>
              </tr>
            </thead>
            <tbody>
              {factions.map((faction) => (
                <tr key={faction.faction}>
                  <td className="left">
                    <Link
                      to={`/factions#${encodeURIComponent(faction.faction)}`}
                      aria-current={faction.faction === factionCode ? 'true' : undefined}
                    >
                      {factionLabel(factionNames, faction.faction)}
                    </Link>
                  </td>
                  <td>{num(faction.players)}</td>
                  <td>{num(faction.active1d)}</td>
                  <td>{num(faction.active7d)}</td>
                  <td>{num(faction.mined)}</td>
                  <td>{num(faction.deposited)}</td>
                  <td>{num(faction.contribution)}</td>
                  <td>{num(faction.pot)}</td>
                  <td>{num(faction.seasonScore)}</td>
                  <td>{num(faction.drill5)}</td>
                  <td>{faction.place ?? '—'}</td>
                  <td>{faction.multiplier.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {factionCode === '' ? (
        comparisonVisible ? (
          <section className="card note">
            Выберите фракцию в таблице — здесь появятся динамика котла, распределение по бурам и топ по вкладу.
          </section>
        ) : null
      ) : detailError ? (
        <section className="card">
          <h3>Детали: {factionTitle}</h3>
          <p className="badge danger">{detailError}</p>
          <p className="muted">Детали фракции не загрузились. Сравнение фракций выше осталось доступным.</p>
        </section>
      ) : detailIncomplete ? (
        <section className="card">
          <h3>Детали: {factionTitle}</h3>
          <p className="badge danger">Ответ сервера неполный — детали фракции не показаны</p>
          <p className="muted">Сравнение фракций выше осталось доступным.</p>
        </section>
      ) : !detailData ? (
        <section className="card">Загрузка деталей фракции…</section>
      ) : (
        <>
          <section className="card">
            <h3>Котёл и очки сезона: {factionTitle}</h3>
            {timeline.length > 0 ? (
              <>
                <p className="muted">{timelineSummaries}</p>
                <div
                  role="img"
                  aria-label={`Динамика котла и очков сезона фракции ${factionTitle}. ${timelineSummaries}.`}
                >
                  <ResponsiveContainer width="100%" height={240}>
                    <LineChart data={timeline}>
                      <CartesianGrid stroke={CHART_COLORS.grid} />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: CHART_COLORS.muted, fontSize: 11 }}
                        axisLine={AXIS_LINE}
                        tickLine={AXIS_TICK_LINE}
                        tickFormatter={(value) => shortDate(String(value))}
                        minTickGap={24}
                      />
                      <YAxis
                        tick={{ fill: CHART_COLORS.muted, fontSize: 11 }}
                        axisLine={AXIS_LINE}
                        tickLine={AXIS_TICK_LINE}
                      />
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        labelStyle={{ color: CHART_COLORS.ink }}
                        itemStyle={{ color: CHART_COLORS.ink }}
                        cursor={{ stroke: CHART_COLORS.grid, strokeWidth: 1 }}
                        labelFormatter={(value) => shortDate(String(value))}
                        formatter={(value) => num(Number(value))}
                      />
                      <Line
                        type="monotone"
                        dataKey="pot"
                        name="Котёл"
                        stroke={CHART_COLORS.warning}
                        dot={false}
                        activeDot={{ r: 4, fill: CHART_COLORS.warning, stroke: CHART_COLORS.surface }}
                      />
                      <Line
                        type="monotone"
                        dataKey="seasonScore"
                        name="Очки сезона"
                        stroke={CHART_COLORS.primary}
                        dot={false}
                        activeDot={{ r: 4, fill: CHART_COLORS.primary, stroke: CHART_COLORS.surface }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </>
            ) : (
              <p className="note">
                История котла появится после первых дневных срезов — пока график строить не по чему.
              </p>
            )}
          </section>

          <section className="card">
            <h3>Распределение по бурам: {factionTitle}</h3>
            <p className="muted">{drillSummary}</p>
            {drillRows.length === 0 ? (
              <p className="note">Распределения по бурам пока нет — игроков этой фракции в зеркале не видно.</p>
            ) : (
              <table>
                <caption className="visually-hidden">Распределение игроков фракции по бурам</caption>
                <thead>
                  <tr>
                    <th scope="col" className="left">
                      Бур
                    </th>
                    <th scope="col">Игроки</th>
                  </tr>
                </thead>
                <tbody>
                  {drillRows.map((row) => (
                    <tr key={row.drill}>
                      <td className="left">{row.drill}</td>
                      <td>{num(row.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="card">
            <h3>Топ по вкладу: {factionTitle}</h3>
            {segmentsError ? (
              <p className="note">
                Подписи сегментов недоступны ({segmentsError}) — в таблице коды сегментов.
              </p>
            ) : null}
            {detailData.topPlayers.length === 0 ? (
              <p className="note">Вклада ещё нет: в зеркале нет игроков этой фракции.</p>
            ) : (
              <table>
                <caption className="visually-hidden">Топ фракции по вкладу</caption>
                <thead>
                  <tr>
                    <th scope="col" className="left">
                      Игрок
                    </th>
                    <th scope="col">Вклад</th>
                    <th scope="col">Сдано</th>
                    <th scope="col">Бур</th>
                    <th scope="col" className="left">
                      Сегмент
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {detailData.topPlayers.map((row) => (
                    <tr key={row.id}>
                      <td className="left">
                        <Link to={`/players/${encodeURIComponent(row.id)}`}>{row.name}</Link>
                      </td>
                      <td>{num(row.contribution)}</td>
                      <td>{num(row.deposited)}</td>
                      <td>{row.drill}</td>
                      <td className="left">
                        <span className={`seg ${row.segment}`}>{segmentLabel(row.segment, segmentLabels)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}
