import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { OreLevel } from '@novus/shared';
import { api } from '../api';
import { date, dateTime, num, plural, shortDate } from '../format';
import { dashboardErrorMessage, factionLabel, useFactionNames } from '../labels';
import { sanitizePlayerDetail } from '../player';
import { buildSegmentLabels, sanitizeSegments, segmentLabel } from '../segments';
import { CHART_COLORS, LEVEL_COLORS } from '../theme';
import type { PlayerDetailResponse, SegmentsResponse } from '../types';

/** Ответ карточки игрока: данные, ошибка загрузки или признак неполного ответа. */
interface LoadedCard {
  data: PlayerDetailResponse | null;
  /** Ошибка загрузки: текст из ответа сервера. */
  error: string | null;
  /** Ответ без нужных полей: карточку по нему показать нельзя. */
  incomplete: boolean;
}

/** Одна серия графика: ключ данных, русское имя и цвет палитры. */
interface ChartSeries {
  key: 'mined' | 'deposited' | 'drill';
  name: string;
  color: string;
}

/**
 * Текст ошибки для показа: путь в сообщении сервера приходит percent-encoded —
 * декодируем его, чтобы в интерфейсе был читаемый id, а не набор %D0.
 */
function readableError(message: string): string {
  return message.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

/**
 * Сводка по накопленным значениям: последнее значение с датой и максимум с датой.
 * Добыча и сдача в player_daily — накопленные итоги, а не дневные потоки:
 * суммировать их по дням бессмысленно, поэтому суммы в сводке нет.
 */
function historySummary(label: string, rows: { day: number; value: number; date: string }[]): string {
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

/** Цвет уровня руды: из палитры игры, для уровня вне 1–5 — нейтральный цвет темы. */
function levelColor(level: string): string {
  return LEVEL_COLORS[Number(level) as OreLevel] ?? CHART_COLORS.muted;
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

/**
 * График истории: role="img" с подписью и текстовая сводка рядом —
 * график не должен быть единственным носителем числа.
 */
function HistoryChart(props: {
  title: string;
  data: PlayerDetailResponse['daily'];
  series: ChartSeries[];
  allowDecimals: boolean;
  summary: string;
  /** Домен оси Y: задаётся, когда автоматический домен уводит шкалу выше максимума истории. */
  domain?: [number, number];
  /** Явные деления оси Y: целые числа от нуля до максимума истории. */
  ticks?: number[];
}) {
  const { title, data, series, allowDecimals, summary, domain, ticks } = props;
  return (
    <section className="card">
      <h3>{title}</h3>
      <p className="muted">{summary}</p>
      <div role="img" aria-label={`${title}. ${summary}`}>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={data}>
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
              allowDecimals={allowDecimals}
              domain={domain}
              ticks={ticks}
            />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelStyle={{ color: CHART_COLORS.ink }}
              itemStyle={{ color: CHART_COLORS.ink }}
              cursor={{ stroke: CHART_COLORS.grid, strokeWidth: 1 }}
              labelFormatter={(value) => shortDate(String(value))}
              formatter={(value) => num(Number(value))}
            />
            {series.map((series) => (
              <Line
                key={series.key}
                type="monotone"
                dataKey={series.key}
                name={series.name}
                stroke={series.color}
                dot={false}
                activeDot={{ r: 4, fill: series.color, stroke: CHART_COLORS.surface }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

export function PlayerCard() {
  const { id = '' } = useParams();
  // Названия фракций — из общего словаря: те же слова, что на «Обзоре» и «Игроки».
  const factionNames = useFactionNames();
  const [loaded, setLoaded] = useState<LoadedCard | null>(null);
  const [segments, setSegments] = useState<SegmentsResponse['segments']>([]);
  const [segmentsError, setSegmentsError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // Другой игрок — другая карточка: прежние данные показывать нельзя.
    setLoaded(null);
    api
      .player(id)
      .then((value) => {
        if (!alive) return;
        const data = sanitizePlayerDetail(value);
        // Ответ без нужных полей — отдельное состояние: экран на нём не должен падать.
        setLoaded({ data, error: null, incomplete: data === null });
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setLoaded({
          data: null,
          error: dashboardErrorMessage(cause, 'не удалось получить карточку игрока'),
          incomplete: false
        });
      });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    let alive = true;
    api
      .segments()
      .then((value) => {
        if (!alive) return;
        setSegments(sanitizeSegments(value?.segments));
        setSegmentsError(null);
      })
      .catch((cause: unknown) => {
        // Карточка при этом остаётся рабочей: ошибку показываем рядом с сегментом.
        if (!alive) return;
        setSegmentsError(dashboardErrorMessage(cause, 'не удалось получить подписи сегментов'));
      });
    return () => {
      alive = false;
    };
  }, []);

  // Подписи сегментов — из ответа сервера: серверные модули в клиенте не импортируем.
  const segmentLabels = useMemo(() => buildSegmentLabels(segments), [segments]);

  if (loaded === null) {
    return <section className="card">Загрузка карточки игрока…</section>;
  }

  if (loaded.error !== null) {
    return (
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="muted">Карточка игрока</span>
          <Link className="button" to="/players">
            К списку игроков
          </Link>
        </div>
        <p className="badge danger">{readableError(loaded.error)}</p>
        <p className="muted">
          Карточка игрока не загрузилась: проверьте id в адресе или вернитесь к списку игроков.
        </p>
      </section>
    );
  }

  if (loaded.incomplete || loaded.data === null) {
    return (
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="muted">Карточка игрока</span>
          <Link className="button" to="/players">
            К списку игроков
          </Link>
        </div>
        <p className="badge danger">Ответ сервера неполный — карточка игрока не показана</p>
        <p className="muted">Обновите страницу — запрос повторится.</p>
      </section>
    );
  }

  const data = loaded.data;
  const player = data.player;
  const daily = data.daily;
  const factionName = factionLabel(factionNames, player.faction);
  const levels = Object.keys(player.minedByLevel).sort((a, b) => Number(a) - Number(b));

  const minedSummary = historySummary(
    'Добыто',
    daily.map((row) => ({ day: row.day, value: row.mined, date: row.date }))
  );
  const depositedSummary = historySummary(
    'Сдано',
    daily.map((row) => ({ day: row.day, value: row.deposited, date: row.date }))
  );
  const drillSummary = historySummary(
    'Уровень бура',
    daily.map((row) => ({ day: row.day, value: row.drill, date: row.date }))
  );
  // Шкала уровня бура: автоматический домен Recharts уводил верх оси за максимум истории,
  // поэтому домен задаётся явно — от нуля до максимального уровня.
  const maxDrill = daily.reduce((max, row) => (row.drill > max ? row.drill : max), 0);
  const drillDomain: [number, number] = [0, Math.max(1, maxDrill)];
  // Деления оси: целые числа от нуля до максимума истории. Без них Recharts делит домен
  // неравномерно (при максимуме 5 выходят 0, 2, 5) и часть уровней остаётся без подписи.
  // Если максимум больше 10, подписи слиплись бы — тогда деления не задаём, домен автоматический.
  const drillTicks: number[] | undefined =
    maxDrill <= 10 ? Array.from({ length: maxDrill + 1 }, (_, level) => level) : undefined;
  const historyDays = daily.length;
  const activeDays = daily.filter((row) => row.active).length;
  const daysText = `${historyDays} ${plural(historyDays, 'день', 'дня', 'дней')}`;
  const activeText = `${activeDays} ${plural(activeDays, 'день', 'дня', 'дней')}`;

  const kpis = [
    { label: 'Бур', value: num(player.drill) },
    { label: 'Добыто', value: num(player.totalMined) },
    { label: 'Сдано', value: num(player.deposited) },
    { label: 'Вклад', value: num(player.contribution) },
    { label: 'Активных дней за 30', value: num(player.activeDays30) },
    { label: 'Прогресс в когорте, %', value: num(player.progressIndex) },
    { label: 'Риск оттока', value: num(player.churnRisk) },
    { label: 'Стрик дней', value: num(player.dailyStreak) }
  ];

  return (
    <>
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <h2 style={{ margin: 0 }}>{player.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              {factionName} · {player.platform} · в игре {num(player.ageDays)} дн ·{' '}
              <span className={`seg ${player.segment}`}>{segmentLabel(player.segment, segmentLabels)}</span>
            </p>
          </div>
          <Link className="button" to="/players">
            К списку игроков
          </Link>
        </div>
        {segmentsError ? (
          <p className="note">Подписи сегментов недоступны ({segmentsError}) — показан код сегмента.</p>
        ) : null}
        {player.estimated ? (
          <p className="note">Метрики оценочные: истории в зеркале меньше 30 дней.</p>
        ) : null}
        <div className="grid" style={{ marginTop: 12 }}>
          {kpis.map((kpi) => (
            <div key={kpi.label} className="card kpi">
              <span className="kpi-value">{kpi.value}</span>
              <span className="kpi-label">{kpi.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="grid">
        <section className="card">
          <h3>Руда по уровням</h3>
          {levels.length === 0 ? (
            <p className="note">Добычи по уровням ещё нет — в зеркале нет срезов руды.</p>
          ) : (
            <table>
              <caption className="visually-hidden">Руда игрока по уровням: добыто и в наличии</caption>
              <thead>
                <tr>
                  <th scope="col" className="left">
                    Уровень
                  </th>
                  <th scope="col">Добыто</th>
                  <th scope="col">В наличии</th>
                </tr>
              </thead>
              <tbody>
                {levels.map((level) => (
                  <tr key={level}>
                    <td className="left" style={{ color: levelColor(level) }}>
                      +{level}
                    </td>
                    <td>{num(player.minedByLevel[level] ?? 0)}</td>
                    <td>{num(player.stockByLevel[level] ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card">
          <h3>База</h3>
          {/* Класс kv: значения здесь бывают длиннее колонки (оружие, усилители) — их переносим. */}
          <table className="kv">
            <caption className="visually-hidden">База игрока: показатели</caption>
            <tbody>
              <tr>
                <td className="left">Хранилище</td>
                <td>{num(player.storage)}</td>
              </tr>
              <tr>
                <td className="left">Реактор</td>
                <td>{num(player.reactor)}</td>
              </tr>
              <tr>
                <td className="left">Связь</td>
                <td>{num(player.comm)}</td>
              </tr>
              <tr>
                <td className="left">Телепорт</td>
                <td>{num(player.teleport)}</td>
              </tr>
              <tr>
                <td className="left">Переработка: авто / плавка</td>
                <td>
                  {num(player.processorAuto)} / {num(player.processorSmelt)}
                </td>
              </tr>
              <tr>
                <td className="left">Радар</td>
                <td>{num(player.radar)}</td>
              </tr>
              <tr>
                <td className="left">Усилители</td>
                <td>
                  {num(player.enhancerCount)} (сумма уровней {num(player.enhancerPower)})
                </td>
              </tr>
              <tr>
                <td className="left">Оружие</td>
                <td>{player.weapons.length > 0 ? player.weapons.join(', ') : '—'}</td>
              </tr>
              <tr>
                <td className="left">Всего в наличии</td>
                <td>{num(player.totalStock)}</td>
              </tr>
              <tr>
                <td className="left">Обработано</td>
                <td>{num(player.processed)}</td>
              </tr>
              <tr>
                <td className="left">Редкой руды добыто</td>
                <td>{num(player.rareMined)}</td>
              </tr>
              <tr>
                <td className="left">Бур в очереди</td>
                <td>{num(player.pendingDrill)}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="card">
          <h3>Активность</h3>
          <table className="kv">
            <caption className="visually-hidden">Активность игрока: заходы и показатели за день</caption>
            <tbody>
              <tr>
                <td className="left">Регистрация</td>
                <td>{date(player.createdAt)}</td>
              </tr>
              <tr>
                <td className="left">Последний заход</td>
                <td>{dateTime(player.lastActiveAt)}</td>
              </tr>
              <tr>
                <td className="left">Дней без захода</td>
                <td>{num(player.daysSinceLastSeen)}</td>
              </tr>
              <tr>
                <td className="left">Авторизаций за 30 дней</td>
                <td>{num(player.logins30d)}</td>
              </tr>
              <tr>
                <td className="left">Тапов сегодня</td>
                <td>{num(player.dailyTaps)}</td>
              </tr>
              <tr>
                <td className="left">Добыча за день</td>
                <td>{num(player.dailyMined)}</td>
              </tr>
              <tr>
                <td className="left">Обработано за день</td>
                <td>{num(player.dailyProcessed)}</td>
              </tr>
              <tr>
                <td className="left">Сдано за день</td>
                <td>{num(player.dailyDeposited)}</td>
              </tr>
              <tr>
                <td className="left">В среднем за день: бур</td>
                <td>{num(player.drillPerDay)}</td>
              </tr>
              <tr>
                <td className="left">В среднем за день: добыто</td>
                <td>{num(player.minedPerDay)}</td>
              </tr>
              <tr>
                <td className="left">В среднем за день: сдано</td>
                <td>{num(player.depositedPerDay)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </section>

      {data.faction ? (
        <section className="card">
          <h3>Вклад в котёл фракции</h3>
          <p className="muted">
            Фракция: {factionLabel(factionNames, data.faction.faction)}; вклад игрока: {num(player.contribution)}; котёл
            фракции: {num(data.faction.pot)}; очки сезона: {num(data.faction.seasonScore)}.
          </p>
        </section>
      ) : null}

      {daily.length === 0 ? (
        <section className="card">
          <h3>История по дням</h3>
          <p className="note">
            История появится после первых дневных срезов: каждый день делается срез активности игрока.
          </p>
        </section>
      ) : (
        <>
          <section className="card">
            <h3>История по дням</h3>
            <p className="muted">
              В истории {daysText}, из них активных {activeText}. Добыча и сдача — накопленные итоги, а не дневные
              потоки: складывать их по дням бессмысленно.
            </p>
          </section>
          <HistoryChart
            title="Добыча и сдача по дням"
            data={daily}
            allowDecimals={false}
            summary={`${minedSummary}; ${depositedSummary}.`}
            series={[
              { key: 'mined', name: 'Добыто', color: CHART_COLORS.primary },
              { key: 'deposited', name: 'Сдано', color: CHART_COLORS.warning }
            ]}
          />
          <HistoryChart
            title="Уровень бура по дням"
            data={daily}
            allowDecimals={false}
            summary={drillSummary}
            domain={drillDomain}
            ticks={drillTicks}
            series={[{ key: 'drill', name: 'Уровень бура', color: CHART_COLORS.success }]}
          />
        </>
      )}
    </>
  );
}
