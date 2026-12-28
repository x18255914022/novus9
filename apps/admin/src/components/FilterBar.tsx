export interface RangeValue {
  min?: number;
  max?: number;
}

export interface FilterState {
  text: string;
  multi: Record<string, string[]>;
  range: Record<string, RangeValue>;
}

export interface MultiOption {
  value: string;
  label: string;
}

export interface FilterGroup {
  title: string;
  /** Пометка под группой: например, что подписи сегментов не загрузились. */
  note?: string;
  multi: { key: string; label: string; options: MultiOption[] }[];
  ranges: { key: string; label: string }[];
}

interface FilterBarProps {
  groups: FilterGroup[];
  state: FilterState;
  onChange: (state: FilterState) => void;
}

/** Вид выбранной кнопки-фильтра: цвет берём из темы документа, свои значения не заводим. */
const ACTIVE_STYLE = { background: 'var(--accent)', color: 'var(--bg)', borderColor: 'var(--accent)' };

export function FilterBar({ groups, state, onChange }: FilterBarProps) {
  const toggleMulti = (key: string, value: string) => {
    const current = state.multi[key] ?? [];
    const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
    onChange({ ...state, multi: { ...state.multi, [key]: next } });
  };

  const setRange = (key: string, edge: 'min' | 'max', raw: string) => {
    const parsed = raw === '' ? undefined : Number(raw);
    // Нечисловой вход — граница не задана: сервер такие значения и так отбросил бы.
    const value = parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined;
    const current = state.range[key] ?? {};
    onChange({
      ...state,
      range: { ...state.range, [key]: { ...current, [edge]: value } }
    });
  };

  return (
    <div className="filters">
      <div className="field">
        <label htmlFor="filter-q">Поиск по имени или id</label>
        <input
          id="filter-q"
          value={state.text}
          placeholder="например, ivan"
          onChange={(event) => onChange({ ...state, text: event.target.value })}
        />
      </div>
      {groups.map((group) => (
        <div key={group.title} className="card">
          <div className="kpi-label">{group.title}</div>
          {group.note ? <p className="note">{group.note}</p> : null}
          {group.multi.map((filter) => (
            <div key={filter.key} className="field">
              <label>{filter.label}</label>
              {/* Ряд кнопок переносится: длинные подписи сегментов не должны вылезать за карточку. */}
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {filter.options.map((option) => {
                  const active = state.multi[filter.key]?.includes(option.value) === true;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={active ? 'button active' : 'button'}
                      style={active ? ACTIVE_STYLE : undefined}
                      aria-pressed={active}
                      onClick={() => toggleMulti(filter.key, option.value)}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {group.ranges.map((filter) => (
            <div key={filter.key} className="field">
              <label>{filter.label}</label>
              {/* Две границы делят ширину строки: иначе поля выходят за карточку. */}
              <div className="row">
                <input
                  type="number"
                  placeholder="от"
                  style={{ flex: '1 1 0', minWidth: 0 }}
                  value={state.range[filter.key]?.min ?? ''}
                  onChange={(event) => setRange(filter.key, 'min', event.target.value)}
                />
                <input
                  type="number"
                  placeholder="до"
                  style={{ flex: '1 1 0', minWidth: 0 }}
                  value={state.range[filter.key]?.max ?? ''}
                  onChange={(event) => setRange(filter.key, 'max', event.target.value)}
                />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
