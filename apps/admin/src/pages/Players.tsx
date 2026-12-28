import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SortingState } from '@tanstack/react-table';
import { api, csvUrl } from '../api';
import { DataTable, type ColumnSpec } from '../components/DataTable';
import { FilterBar, type FilterGroup, type FilterState } from '../components/FilterBar';
import { ago, num } from '../format';
import { factionLabel, useFactionNames } from '../labels';
import { sanitizePlayers } from '../players';
import { buildSegmentLabels, sanitizeSegments, segmentLabel } from '../segments';
import type { PlayerRowResponse, PlayersResponse, SegmentsResponse } from '../types';

const EMPTY: FilterState = { text: '', multi: {}, range: {} };

/** Есть ли активные фильтры: сбрасывать нечего. */
function hasFilters(state: FilterState): boolean {
  if (state.text.trim() !== '') return true;
  if (Object.values(state.multi).some((values) => values.length > 0)) return true;
  return Object.values(state.range).some((range) => range.min !== undefined || range.max !== undefined);
}

/** Группа «Кто»: фракции — из общего словаря названий, платформы — свои значения. */
function whoGroup(factionNames: Map<string, string>): FilterGroup {
  return {
    title: 'Кто',
    multi: [
      {
        key: 'factions',
        label: 'Фракция',
        options: [...factionNames].map(([value, label]) => ({ value, label }))
      },
      {
        key: 'platforms',
        label: 'Платформа',
        options: [
          { value: 'tg', label: 'Telegram' },
          { value: 'vk', label: 'VK' },
          { value: 'dev', label: 'Dev' }
        ]
      }
    ],
    ranges: []
  };
}

const TIME: FilterGroup = {
  title: 'Время',
  multi: [],
  ranges: [
    { key: 'ageDays', label: 'В игре, дней' },
    { key: 'daysSinceLastSeen', label: 'Не заходил, дней' },
    { key: 'activeDays30', label: 'Активных дней за 30' },
    { key: 'logins30d', label: 'Авторизаций за 30 дней' }
  ]
};

const PROGRESS: FilterGroup = {
  title: 'Прогресс',
  multi: [],
  ranges: [
    { key: 'drill', label: 'Уровень бура' },
    { key: 'radar', label: 'Радар' },
    { key: 'storage', label: 'Хранилище' },
    { key: 'reactor', label: 'Реактор' },
    { key: 'comm', label: 'Связь' },
    { key: 'teleport', label: 'Телепорт' },
    { key: 'processorAuto', label: 'Переработка: авто' },
    { key: 'processorSmelt', label: 'Переработка: плавка' }
  ]
};

const ECONOMY: FilterGroup = {
  title: 'Экономика',
  multi: [],
  ranges: [
    { key: 'totalMined', label: 'Добыто всего' },
    { key: 'totalStock', label: 'В наличии' },
    { key: 'rareMined', label: 'Редкой руды' },
    { key: 'processed', label: 'Переработано' },
    { key: 'deposited', label: 'Сдано' },
    { key: 'contribution', label: 'Вклад' }
  ]
};

const SPEED: FilterGroup = {
  title: 'Скорость и риск',
  multi: [],
  ranges: [
    { key: 'drillPerDay', label: 'Буров в активный день' },
    { key: 'minedPerDay', label: 'Добыча в активный день' },
    { key: 'depositedPerDay', label: 'Сдача в активный день' },
    { key: 'churnRisk', label: 'Риск оттока' },
    { key: 'dailyStreak', label: 'Стрик дней' }
  ]
};

/**
 * Группа сегментов: подписи и счётчики приходят с сервера (/api/segments),
 * свои значения мы не дублируем. Если подписи не загрузились — помечаем это
 * рядом с группой, список игроков при этом продолжает работать.
 */
function segmentGroup(
  segments: SegmentsResponse['segments'],
  labels: Map<string, string>,
  error: string | null
): FilterGroup {
  return {
    title: 'Сегмент',
    note: error ? `Подписи сегментов недоступны (${error}) — в таблице коды сегментов` : undefined,
    multi: [
      {
        key: 'segments',
        label: 'Группа игрока',
        options: segments.map((segment) => ({
          value: segment.id,
          label: `${segmentLabel(segment.id, labels)} · ${segment.count}`
        }))
      }
    ],
    ranges: []
  };
}

/** Группы фильтров на экране: статические из плана и группа сегментов с сервера. */
function buildGroups(
  segments: SegmentsResponse['segments'],
  labels: Map<string, string>,
  segmentsError: string | null,
  factionNames: Map<string, string>
): FilterGroup[] {
  return [
    whoGroup(factionNames),
    segmentGroup(segments, labels, segmentsError),
    TIME,
    PROGRESS,
    ECONOMY,
    SPEED
  ];
}

/**
 * Собирает строку запроса из состояния фильтров.
 * Параметры страницы необязательны: без них строка годится и для таблицы,
 * и для выгрузки CSV — обе ссылки берутся из одного состояния.
 */
function buildQuery(
  state: FilterState,
  sort: string,
  dir: 'asc' | 'desc',
  page?: number,
  pageSize?: number
): string {
  const params = new URLSearchParams();
  if (state.text.trim()) params.set('q', state.text.trim());
  for (const [key, values] of Object.entries(state.multi)) {
    if (values.length > 0) params.set(key, values.join(','));
  }
  for (const [key, range] of Object.entries(state.range)) {
    if (range.min !== undefined) params.set(`${key}Min`, String(range.min));
    if (range.max !== undefined) params.set(`${key}Max`, String(range.max));
  }
  params.set('sort', sort);
  params.set('dir', dir);
  if (page !== undefined) params.set('page', String(page));
  if (pageSize !== undefined) params.set('pageSize', String(pageSize));
  return params.toString();
}

/** Колонки таблицы: подписи сегмента и фракции берём из словарей. */
function buildColumns(
  labels: Map<string, string>,
  factionNames: Map<string, string>
): ColumnSpec<PlayerRowResponse>[] {
  return [
    { id: 'name', header: 'Игрок', align: 'left', accessor: (row) => row.name, cell: (row) => row.name },
    { id: 'faction', header: 'Фракция', align: 'left', accessor: (row) => row.faction, cell: (row) => factionLabel(factionNames, row.faction) },
    { id: 'ageDays', header: 'В игре, дней', accessor: (row) => row.ageDays, cell: (row) => row.ageDays },
    { id: 'daysSinceLastSeen', header: 'Не заходил', accessor: (row) => row.daysSinceLastSeen, cell: (row) => `${row.daysSinceLastSeen} дн` },
    { id: 'activeDays30', header: 'Активных дней', accessor: (row) => row.activeDays30, cell: (row) => row.activeDays30 },
    { id: 'drill', header: 'Бур', accessor: (row) => row.drill, cell: (row) => row.drill },
    { id: 'totalMined', header: 'Добыто', accessor: (row) => row.totalMined, cell: (row) => num(row.totalMined) },
    { id: 'deposited', header: 'Сдано', accessor: (row) => row.deposited, cell: (row) => num(row.deposited) },
    { id: 'contribution', header: 'Вклад', accessor: (row) => row.contribution, cell: (row) => num(row.contribution) },
    { id: 'drillPerDay', header: 'Буров/день', accessor: (row) => row.drillPerDay, cell: (row) => row.drillPerDay.toFixed(2) },
    { id: 'progressIndex', header: 'Прогресс, %', accessor: (row) => row.progressIndex, cell: (row) => row.progressIndex },
    { id: 'churnRisk', header: 'Риск оттока', accessor: (row) => row.churnRisk, cell: (row) => row.churnRisk },
    {
      id: 'segment',
      header: 'Сегмент',
      align: 'left',
      accessor: (row) => row.segment,
      cell: (row) => <span className={`seg ${row.segment}`}>{segmentLabel(row.segment, labels)}</span>
    },
    { id: 'lastActiveAt', header: 'Активность', align: 'left', accessor: (row) => row.lastActiveAt, cell: (row) => ago(row.lastActiveAt) }
  ];
}

export function Players() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FilterState>(EMPTY);
  const [search, setSearch] = useState('');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'contribution', desc: true }]);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(50);
  const [data, setData] = useState<PlayersResponse | null>(null);
  const [segments, setSegments] = useState<SegmentsResponse['segments']>([]);
  // Ошибки раздельные: сбой подписей сегментов не должен выглядеть как отказ списка игроков.
  const [playersError, setPlayersError] = useState<string | null>(null);
  const [segmentsError, setSegmentsError] = useState<string | null>(null);

  // Поиск ждём 300 мс: каждый символ не должен быть отдельным запросом.
  useEffect(() => {
    if (filters.text === search) return;
    const timer = setTimeout(() => setSearch(filters.text), 300);
    return () => clearTimeout(timer);
  }, [filters.text, search]);

  const sort = sorting[0]?.id ?? 'contribution';
  const dir: 'asc' | 'desc' = sorting[0]?.desc ? 'desc' : 'asc';

  // Пока текст поиска не применён, запрос не пересобираем:
  // иначе ушёл бы запрос со старым поиском и новым фильтром.
  const searchReady = filters.text === search;
  const applied = useMemo(() => ({ ...filters, text: search }), [filters, search]);

  // Названия фракций — из общего словаря: те же слова, что на «Обзоре».
  const factionNames = useFactionNames();
  // Подписи сегментов — из ответа сервера: серверные модули в клиенте не импортируем.
  const segmentLabels = useMemo(() => buildSegmentLabels(segments), [segments]);
  const groups = useMemo(
    () => buildGroups(segments, segmentLabels, segmentsError, factionNames),
    [segments, segmentLabels, segmentsError, factionNames]
  );
  const columns = useMemo(
    () => buildColumns(segmentLabels, factionNames),
    [segmentLabels, factionNames]
  );

  // Таблица и выгрузка собираются из одного состояния фильтров и одной сортировки:
  // разойтись по выборке они не могут. В выгрузку параметры страницы не идут —
  // сервер отдаёт в CSV всю отфильтрованную выборку, а не страницу.
  const tableQuery = useMemo(
    () => buildQuery(applied, sort, dir, page, pageSize),
    [applied, sort, dir, page, pageSize]
  );
  const exportQuery = useMemo(() => buildQuery(applied, sort, dir), [applied, sort, dir]);

  useEffect(() => {
    if (!searchReady) return;
    let alive = true;
    api
      .players(tableQuery)
      .then((value) => {
        if (!alive) return;
        const players = sanitizePlayers(value);
        if (!players) {
          // Нестандартный ответ — это не пустой список: показываем ошибку, а не «ничего не найдено».
          setData(null);
          setPlayersError('Ответ сервера неполный — список игроков неизвестен');
          return;
        }
        setData(players);
        setPlayersError(null);
      })
      .catch((cause: Error) => {
        if (alive) {
          // Ошибка запроса: прошлую выборку показывать нельзя —
          // она принадлежит другому фильтру, и пользователь прочтёт её как новую.
          setData(null);
          setPlayersError(cause.message);
        }
      });
    return () => {
      alive = false;
    };
  }, [tableQuery, searchReady]);

  useEffect(() => {
    let alive = true;
    api
      .segments()
      .then((value) => {
        if (alive) {
          setSegments(sanitizeSegments(value?.segments));
          setSegmentsError(null);
        }
      })
      .catch((cause: Error) => {
        // Список игроков при этом остаётся рабочим: ошибку показываем рядом с группой сегментов.
        if (alive) setSegmentsError(cause.message);
      });
    return () => {
      alive = false;
    };
  }, []);

  const resetFilters = (): void => {
    setFilters(EMPTY);
    // Поиск сбрасываем сразу, не дожидаясь debounce.
    setSearch('');
    setPage(1);
  };

  return (
    <>
      <section className="card">
        <h2>Игроки</h2>
        <FilterBar
          groups={groups}
          state={filters}
          onChange={(state) => {
            setFilters(state);
            setPage(1);
          }}
        />
      </section>
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <span className="muted">
            {playersError
              ? 'Загрузка не удалась'
              : data
                ? data.total === 0
                  ? 'ничего не найдено'
                  : `Найдено ${data.total}`
                : 'Загрузка…'}
            {data?.estimated ? ' · метрики скорости — оценка, истории пока мало' : ''}
          </span>
          <div className="row">
            <button className="button" onClick={resetFilters} disabled={!hasFilters(filters)}>
              Сбросить фильтры
            </button>
            <button
              className="button"
              onClick={() => {
                void navigator.clipboard.writeText(
                  (data?.rows ?? []).map((row) => row.id).join('\n')
                );
              }}
            >
              Скопировать id страницы
            </button>
            <a className="button" href={csvUrl(exportQuery)} download>
              Выгрузить CSV
            </a>
          </div>
        </div>
        {playersError ? <p className="badge danger">{playersError}</p> : null}
        {data ? (
          <DataTable
            caption="Игроки: список игроков с фильтрами"
            columns={columns}
            rows={data.rows}
            rowKey={(row) => row.id}
            sorting={sorting}
            onSortingChange={(next) => {
              setSorting(next);
              setPage(1);
            }}
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPageChange={setPage}
            onRowClick={(row) => navigate(`/players/${row.id}`)}
          />
        ) : null}
      </section>
    </>
  );
}
