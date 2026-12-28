/** Минимальное время, которое сплэш висит с момента старта модуля: экран не мигает. */
export const SPLASH_MIN_MS = 800;
/** Длительность плавного гашения; совпадает с transition в index.html. */
export const SPLASH_FADE_MS = 360;

/** Минимальный контракт элемента сплэша: хватает и настоящему HTMLElement, и заглушке в тесте. */
export interface SplashElement {
  dataset: Record<string, string | undefined>;
  remove(): void;
}

/** Сколько ещё держать сплэш, если он показан в shownAt, а сейчас now. */
export function splashWaitMs(shownAt: number, now: number): number {
  return Math.max(0, SPLASH_MIN_MS - (now - shownAt));
}

/**
 * Гасит стартовый сплэш из index.html и убирает его из DOM.
 *
 * Сначала выдерживает минимальную паузу (splashWaitMs), затем ставит state=closing
 * (плавное гашение по CSS) и через SPLASH_FADE_MS удаляет элемент. Повторные вызовы
 * безопасны: пока идёт пауза или гашение, состояние уже занято.
 */
export function hideSplash(splash: SplashElement | null, shownAt: number, now = performance.now()): void {
  if (!splash || splash.dataset.state) return;
  splash.dataset.state = 'waiting';
  window.setTimeout(() => {
    splash.dataset.state = 'closing';
    window.setTimeout(() => splash.remove(), SPLASH_FADE_MS);
  }, splashWaitMs(shownAt, now));
}
