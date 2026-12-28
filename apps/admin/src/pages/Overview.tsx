import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import type { OreLevel } from '@novus/shared';
import { api } from '../api';
import { sanitizeFaction } from '../factions';
import { num, percent, shortDate } from '../format';
import { factionLabel, useDashboardData } from '../labels';
import { toNumber } from '../sanitize';
import { CHART_COLORS, LEVEL_COLORS } from '../theme';
import type { OverviewResponse } from '../types';

/** Периоды, за которые смотрим срез данных. */
const PERIODS = [7, 30, 90];

/** Вид выбранной кнопки периода: цвет берём из темы документа, свои значения не заводим. */
const ACTIVE_STYLE = { background: 'var(--accent)', color: 'var(--bg)', borderColor: 'var(--accent)' };

/** Ключи серий графиков: подписи показываются по-русски, ключи данных — служебные. */
type SeriesKey = 'active' | 'new' | 'mined' | 'deposited';

type Series = OverviewResponse['series'][number];

/** Ответ сервера с пометкой периода: показываем только тот, что относится к выбранному периоду. */
interface LoadedOverview {
  days: number;
  data: OverviewResponse | null;
  /** Ошибка загрузки: текст из ответа сервера. */
  error: string | null;
  /** Ответ без нужных полей: обзор по нему показать нельзя. */
  incomplete: boolean;
}

/** Строка дневного ряда: поля приводим к ожидаемому виду, чтобы график не ломался. */
function sanitizeSeries(row: Partial<Series> | null | undefined): Series {
  const value = row ?? {};
  return {
    day: toNumber(value.day),
    date: typeof value.date === 'string' ? value.date : '',
    active: toNumber(value.active),
    new: toNumber(value.new),
    mined: toNumber(value.mined),
    deposited: toNumber(value.deposited),
    contribution: toNumber(value.contribution),
    playersTotal: toNumber(value.playersTotal)
  };
}

/**
 * Ответ /api/overview: сервер может ответить 200 OK, но без нужных полей.
 * Без KPI или без рядов обзор показать нельзя — такое состояние отдельное,
 * иначе нестандартный ответ роняет весь экран вместе с навигацией.
 */
function sanitizeOverview(raw: unknown): OverviewResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<OverviewResponse>;
  const kpi = value.kpi;
  if (!kpi || typeof kpi !== 'object') return null;
  const kpiKeys = [
    'playersTotal',
    'active1d',
    'active7d',
    'newToday',
    'dormant7d',
    'dormant30d',
    'highRisk'
  ] as const;
  for (const key of kpiKeys) {
    if (typeof kpi[key] !== 'number' || !Number.isFinite(kpi[key])) return null;
  }
  const series = value.series;
  const drillDistribution = value.drillDistribution;
  const funnel = value.funnel;
  const factions = value.factions;
  if (!Array.isArray(series)) return null;
  if (!Array.isArray(drillDistribution)) return null;
  if (!Array.isArray(funnel)) return null;
  if (!Array.isArray(factions)) return null;
  return {
    kpi: {
      playersTotal: kpi.playersTotal,
      active1d: kpi.active1d,
      active7d: kpi.active7d,
      newToday: kpi.newToday,
      dormant7d: kpi.dormant7d,
      dormant30d: kpi.dormant30d,
      highRisk: kpi.highRisk
    },
    series: series.map((row) => sanitizeSeries(row)),
    drillDistribution: drillDistribution.map((row) => ({
      drill: toNumber(row?.drill),
      count: toNumber(row?.count)
    })),
    funnel: funnel.map((row) => ({
      step: typeof row?.step === 'string' ? row.step : '',
      count: toNumber(row?.count)
    })),
    factions: factions.map((row) => sanitizeFaction(row))
  };
}

/** Итог серии за период. */
function seriesTotal(series: Series[], key: SeriesKey): number {
  return series.reduce((sum, row) => sum + row[key], 0);
}

/** Максимум серии за период и день, когда он был достигнут. */
function seriesPeak(series: Series[], key: SeriesKey): { value: number; date: string } {
  let value = 0;
  let date = '';
  for (const row of series) {
    if (row[key] > value) {
      value = row[key];
      date = row.date;
    }
  }
  return { value, date };
}

/** Текстовая сводка по серии: график не должен быть единственным носителем числа. */
function seriesSummary(label: string, key: SeriesKey, series: Series[]): string {
  const total = seriesTotal(series, key);
  const peak = seriesPeak(series, key);
  if (peak.date === '') return `${label}: данных нет`;
  return `${label}: всего ${num(total)}, максимум ${num(peak.value)} (${shortDate(peak.date)})`;
}

/** Цвет столбца распределения: уровень бура из палитры игры, для уровня вне 1–5 — нейтральный цвет темы. */
function drillColor(drill: number): string {
  if (drill >= 1 && drill <= 5) return LEVEL_COLORS[drill as OreLevel];
  return CHART_COLORS.muted;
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

export function Overview() {
  const [days, setDays] = useState(30);
  const [loaded, setLoaded] = useState<LoadedOverview | null>(null);
  // Статус и словарь названий из одной подписки на общий кэш.
  const { status, factionNames } = useDashboardData();

  useEffect(() => {
    let alive = true;
    api
      .overview(days)
      .then((value) => {
        if (!alive) return;
        const data = sanitizeOverview(value);
        // Ответ без нужных полей — отдельное состояние: экран на нём не должен падать.
        setLoaded({ days, data, error: null, incomplete: data === null });
      })
      .catch((cause: Error) => {
        if (!alive) return;
        const message = cause.message.trim() ? cause.message : 'не удалось получить данные обзора';
        // Данные прошлого периода вместе с ошибкой уходят: показывать их нельзя.
        setLoaded({ days, data: null, error: message, incomplete: false });
      });
    return () => {
      alive = false;
    };
  }, [days]);

  // Пока ответ за выбранный период не пришёл — показываем загрузку, а не срез прошлого периода.
  const loading = loaded?.days !== days;
  const data = loading ? null : (loaded?.data ?? null);
  const error = loading ? null : (loaded?.error ?? null);
  const incomplete = !loading && loaded?.incomplete === true;

  const header = (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>Обзор</h2>
        <div className="row">
          {PERIODS.map((period) => {
            const active = days === period;
            return (
              <button
                key={period}
                type="button"
                className="button"
                style={active ? ACTIVE_STYLE : undefined}
                aria-pressed={active}
                onClick={() => setDays(period)}
              >
                {period} дней
              </button>
            );
          })}
        </div>
      </div>
      {status?.estimated ? (
        <p className="note">
          В зеркале собрана история за {status.historyDays} дн. — метрики за выбранные {days} дн. посчитаны по неполному
          окну, часть значений оценочная.
        </p>
      ) : null}
    </section>
  );

  if (error) {
    return (
      <>
        {header}
        <section className="card">
          <p className="badge danger">{error}</p>
          <p className="muted">Обзор не загрузился. Смените период — запрос повторится.</p>
        </section>
      </>
    );
  }

  if (incomplete) {
    return (
      <>
        {header}
        <section className="card">
          <p className="badge danger">Ответ сервера неполный — обзор не показан</p>
          <p className="muted">Смените период — запрос повторится.</p>
        </section>
      </>
    );
  }

  if (loading) {
    return (
      <>
        {header}
        <section className="card">Загрузка…</section>
      </>
    );
  }

  if (!data || data.kpi.playersTotal === 0) {
    return (
      <>
        {header}
        <section className="card">В зеркале нет игроков — обзор пока нечего показывать.</section>
      </>
    );
  }

  const kpis = [
    { label: 'Игроков', value: num(data.kpi.playersTotal) },
    { label: 'Активны за сутки', value: num(data.kpi.active1d) },
    { label: 'Активны за 7 дней', value: num(data.kpi.active7d) },
    { label: 'Новых сегодня', value: num(data.kpi.newToday) },
    { label: 'Не заходили 7+ дней', value: num(data.kpi.dormant7d) },
    { label: 'Не заходили 30+ дней', value: num(data.kpi.dormant30d) },
    { label: 'Риск оттока', value: num(data.kpi.highRisk) }
  ];

  const activeSummary = seriesSummary('Активные', 'active', data.series);
  const newSummary = seriesSummary('Новые', 'new', data.series);
  const minedSummary = seriesSummary('Добыто', 'mined', data.series);
  const depositedSummary = seriesSummary('Сдано', 'deposited', data.series);

  const drillTotal = data.drillDistribution.reduce((sum, row) => sum + row.count, 0);
  const topDrill = data.drillDistribution.reduce(
    (best, row) => (row.count > best.count ? row : best),
    { drill: 0, count: 0 }
  );
  const drillSummary =
    topDrill.count > 0
      ? `Всего игроков: ${num(drillTotal)}; больше всего на ${topDrill.drill} уровне бура — ${num(topDrill.count)}`
      : `Всего игроков: ${num(drillTotal)}`;

  return (
    <>
      {header}

      <section className="card">
        <div className="grid">
          {kpis.map((kpi) => (
            <div key={kpi.label} className="card kpi">
              <span className="kpi-value">{kpi.value}</span>
              <span className="kpi-label">{kpi.label}</span>
            </div>
          ))}
        </div>
      </section>

      {data.series.length > 0 ? (
        <>
          <section className="card">
            <h3>Активность по дням</h3>
            <p className="muted">
              {activeSummary}; {newSummary}
            </p>
            <div role="img" aria-label={`Активность по дням за ${days} дней. ${activeSummary}. ${newSummary}.`}>
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={data.series}>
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
                    allowDecimals={false}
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
                    dataKey="active"
                    name="Активные"
                    stroke={CHART_COLORS.primary}
                    dot={false}
                    activeDot={{ r: 4, fill: CHART_COLORS.primary, stroke: CHART_COLORS.surface }}
                  />
                  <Line
                    type="monotone"
                    dataKey="new"
                    name="Новые"
                    stroke={CHART_COLORS.success}
                    dot={false}
                    activeDot={{ r: 4, fill: CHART_COLORS.success, stroke: CHART_COLORS.surface }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="card">
            <h3>Экономика по дням</h3>
            <p className="muted">
              {minedSummary}; {depositedSummary}
            </p>
            <div role="img" aria-label={`Экономика по дням за ${days} дней. ${minedSummary}. ${depositedSummary}.`}>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={data.series}>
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
                    cursor={{ fill: CHART_COLORS.grid, fillOpacity: 0.25, stroke: 'none' }}
                    labelFormatter={(value) => shortDate(String(value))}
                    formatter={(value) => num(Number(value))}
                  />
                  <Bar dataKey="mined" name="Добыто" fill={CHART_COLORS.primary} />
                  <Bar dataKey="deposited" name="Сдано" fill={CHART_COLORS.warning} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </>
      ) : (
        <section className="card">Дневных срезов за выбранный период нет — графики строить не по чему.</section>
      )}

      <section className="card">
        <h3>Распределение по бурам</h3>
        <p className="muted">{drillSummary}</p>
        <div role="img" aria-label={`Распределение игроков по уровням бура. ${drillSummary}.`}>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data.drillDistribution}>
              <CartesianGrid stroke={CHART_COLORS.grid} />
              <XAxis
                dataKey="drill"
                tick={{ fill: CHART_COLORS.muted, fontSize: 11 }}
                axisLine={AXIS_LINE}
                tickLine={AXIS_TICK_LINE}
                tickFormatter={(value) => `Уровень бура ${value}`}
                minTickGap={16}
              />
              <YAxis
                tick={{ fill: CHART_COLORS.muted, fontSize: 11 }}
                axisLine={AXIS_LINE}
                tickLine={AXIS_TICK_LINE}
                allowDecimals={false}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelStyle={{ color: CHART_COLORS.ink }}
                itemStyle={{ color: CHART_COLORS.ink }}
                cursor={{ fill: CHART_COLORS.grid, fillOpacity: 0.25, stroke: 'none' }}
                labelFormatter={(value) => `Уровень бура ${value}`}
                formatter={(value) => num(Number(value))}
              />
              <Bar dataKey="count" name="Игроки" radius={[4, 4, 0, 0]}>
                {data.drillDistribution.map((row) => (
                  <Cell key={row.drill} fill={drillColor(row.drill)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h3>Воронка</h3>
        <table>
          <caption className="visually-hidden">Воронка игроков по этапам</caption>
          <thead>
            <tr>
              <th scope="col" className="left">
                Этап
              </th>
              <th scope="col">Игроков</th>
              <th scope="col" className="left">
                Доля
              </th>
            </tr>
          </thead>
          <tbody>
            {data.funnel.map((row) => {
              const share = percent(row.count, data.kpi.playersTotal);
              return (
                <tr key={row.step}>
                  <td className="left">{row.step}</td>
                  <td>
                    {num(row.count)} <span className="muted">({share})</span>
                  </td>
                  <td className="left">
                    <div style={{ background: 'var(--surface-2)', borderRadius: 4, height: 8, width: 160 }}>
                      <div
                        style={{
                          background: 'var(--accent)',
                          borderRadius: 4,
                          height: 8,
                          width: `${row.count > 0 ? Math.max(2, Math.round((row.count / Math.max(1, data.kpi.playersTotal)) * 100)) : 0}%`
                        }}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h3>Фракции</h3>
        <table>
          <caption className="visually-hidden">Сводка по фракциям</caption>
          <thead>
            <tr>
              <th scope="col" className="left">
                Фракция
              </th>
              <th scope="col">Игроки</th>
              <th scope="col">Активны за сутки</th>
              <th scope="col">Добыто</th>
              <th scope="col">Сдано</th>
              <th scope="col">Вклад</th>
              <th scope="col">Котёл</th>
              <th scope="col">Очки сезона</th>
              <th scope="col">Место</th>
            </tr>
          </thead>
          <tbody>
            {data.factions.map((faction) => (
              <tr key={faction.faction}>
                <td className="left">
                  <Link to={`/factions#${faction.faction}`}>{factionLabel(factionNames, faction.faction)}</Link>
                </td>
                <td>{num(faction.players)}</td>
                <td>{num(faction.active1d)}</td>
                <td>{num(faction.mined)}</td>
                <td>{num(faction.deposited)}</td>
                <td>{num(faction.contribution)}</td>
                <td>{num(faction.pot)}</td>
                <td>{num(faction.seasonScore)}</td>
                <td>{faction.place ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
