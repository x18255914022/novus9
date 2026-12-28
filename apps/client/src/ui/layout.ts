/** Свободная область сцены: между верхними чипами HUD и панелью квоты. */
export interface FreeArea {
  top: number;
  bottom: number;
}

let current: FreeArea | null = null;
let root: HTMLElement | null = null;

export function freeArea(): FreeArea {
  return current ?? { top: 64, bottom: window.innerHeight * 0.7 };
}

function measure(element: HTMLElement): FreeArea {
  const chips = element.querySelector('.hud-top');
  const quota = element.querySelector('.hud-quota');
  return {
    top: chips ? chips.getBoundingClientRect().bottom : 64,
    bottom: quota ? quota.getBoundingClientRect().top : window.innerHeight - 56
  };
}

/**
 * Вызывается из renderHud после отрисовки: сообщает сцене, где кончается HUD.
 * Событие отправляется только когда границы изменились.
 */
export function publishFreeArea(element: HTMLElement): void {
  root = element;
  const { top, bottom } = measure(element);
  if (current && Math.abs(top - current.top) < 1 && Math.abs(bottom - current.bottom) < 1) return;
  current = { top, bottom };
  document.dispatchEvent(new CustomEvent('novus:layout'));
}

// Панель квоты прижата к низу, поэтому при изменении размера окна её границы сдвигаются
// без перерисовки HUD. Публикуем область заново, чтобы сцена пересчитала раскладку на resize.
window.addEventListener('resize', () => {
  if (root?.isConnected) publishFreeArea(root);
});
