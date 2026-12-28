/**
 * Настройки игрока: звук, громкость, вибрация и тряска экрана.
 * Хранятся в localStorage, поэтому работают без сети и переживают перезапуск.
 */
export interface Settings {
  sound: boolean;
  /** Громкость эффектов, 0..1. */
  volume: number;
  haptics: boolean;
  shake: boolean;
}

const KEY = 'novus-settings';
const DEFAULTS: Settings = { sound: true, volume: 0.6, haptics: true, shake: true };

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      sound: typeof parsed.sound === 'boolean' ? parsed.sound : DEFAULTS.sound,
      volume: typeof parsed.volume === 'number' && parsed.volume >= 0 && parsed.volume <= 1 ? parsed.volume : DEFAULTS.volume,
      haptics: typeof parsed.haptics === 'boolean' ? parsed.haptics : DEFAULTS.haptics,
      shake: typeof parsed.shake === 'boolean' ? parsed.shake : DEFAULTS.shake
    };
  } catch {
    // Приватный режим или отсутствие localStorage: держим значения по умолчанию.
    return { ...DEFAULTS };
  }
}

let current = read();

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Записать нельзя — настройка всё равно действует до перезапуска.
  }
  return current;
}

/**
 * Системная просьба уменьшить движение. В отличие от вибрации и тряски она живёт в настройках
 * устройства, а не в localStorage, поэтому читается отдельно и обновляется на лету.
 */
const motionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reducedMotion = motionQuery?.matches ?? false;
motionQuery?.addEventListener('change', (event) => {
  reducedMotion = event.matches;
});

export function prefersReducedMotion(): boolean {
  return reducedMotion;
}
