import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState
} from '@tanstack/react-table';
import type { ReactNode } from 'react';

export interface ColumnSpec<T> {
  id: string;
  header: string;
  /**
   * Значение колонки. TanStack включает сортировку по заголовку только у колонок
   * с accessor'ом: без него клик по заголовку ничего не делает.
   */
  accessor: (row: T) => unknown;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
}

export interface DataTableProps<T> {
  /** Подпись таблицы: её читает скринридер, на экране она скрыта. */
  caption: string;
  columns: ColumnSpec<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  sorting: SortingState;
  onSortingChange: (sorting: SortingState) => void;
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onRowClick?: (row: T) => void;
}

/** Знак направления сортировки в заголовке колонки. */
const SORT_MARKS: Record<string, string> = { asc: ' ↑', desc: ' ↓' };

/** Направление сортировки для aria-sort. */
function ariaSort(state: false | 'asc' | 'desc'): 'ascending' | 'descending' | 'none' {
  if (state === 'asc') return 'ascending';
  if (state === 'desc') return 'descending';
  return 'none';
}

export function DataTable<T>(props: DataTableProps<T>) {
  const definitions: ColumnDef<T>[] = props.columns.map((column) => ({
    id: column.id,
    header: column.header,
    accessorFn: column.accessor,
    cell: (context) => column.cell(context.row.original),
    enableSorting: true
  }));

  const table = useReactTable({
    data: props.rows,
    columns: definitions,
    state: { sorting: props.sorting },
    manualSorting: true,
    manualPagination: true,
    pageCount: Math.ceil(props.total / props.pageSize),
    getCoreRowModel: getCoreRowModel(),
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(props.sorting) : updater;
      // TanStack умеет снимать сортировку с колонки (третье нажатие). Пустую
      // сортировку не применяем — сервер молча вернул бы сортировку по вкладу.
      // Вместо снятия переворачиваем направление текущей сортировки.
      if (next.length === 0) {
        const current = props.sorting[0];
        if (current) props.onSortingChange([{ id: current.id, desc: !current.desc }]);
        return;
      }
      props.onSortingChange(next);
    }
  });

  const align = (id: string): string => {
    const column = props.columns.find((item) => item.id === id);
    return column?.align === 'left' ? 'left' : 'right';
  };

  // Диапазон строк на странице: «51–100 из 120», а не «1–100 из 120».
  const from = (props.page - 1) * props.pageSize + 1;
  const to = Math.min(props.page * props.pageSize, props.total);

  return (
    <>
      {/* Широкая таблица прокручивается внутри карточки: иначе страница разъезжается вбок. */}
      <div className="table-scroll">
        <table>
          <caption className="visually-hidden">{props.caption}</caption>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => {
                const sortHandler = header.column.getToggleSortingHandler();
                return (
                  <th
                    key={header.id}
                    scope="col"
                    className={align(header.column.id)}
                    tabIndex={0}
                    aria-sort={ariaSort(header.column.getIsSorted())}
                    onClick={sortHandler}
                    onKeyDown={(event) => {
                      // Заголовок сортирует с клавиатуры: Enter или Пробел.
                      if (event.key !== 'Enter' && event.key !== ' ') return;
                      // Пробел иначе прокручивает страницу.
                      event.preventDefault();
                      sortHandler?.(event);
                    }}
                  >
                    {flexRender(header.column.columnDef.header, header.getContext())}
                    {SORT_MARKS[header.column.getIsSorted() as string] ?? ''}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => {
            const activate = (): void => props.onRowClick?.(row.original);
            return (
              <tr
                key={props.rowKey(row.original)}
                tabIndex={props.onRowClick ? 0 : undefined}
                onClick={activate}
                onKeyDown={(event) => {
                  // Строка открывается с клавиатуры: Enter.
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  activate();
                }}
                style={props.onRowClick ? { cursor: 'pointer' } : undefined}
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className={align(cell.column.id)}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        </table>
      </div>
      <div className="pager">
        {/* Пустое состояние описывает шапка таблицы — здесь только диапазон строк. */}
        <span>{props.total > 0 ? `${from}–${to} из ${props.total}` : ''}</span>
        <button className="button" onClick={() => props.onPageChange(props.page - 1)} disabled={props.page <= 1}>
          Назад
        </button>
        <button
          className="button"
          onClick={() => props.onPageChange(props.page + 1)}
          disabled={props.page * props.pageSize >= props.total}
        >
          Вперёд
        </button>
      </div>
    </>
  );
}
