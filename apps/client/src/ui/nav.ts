import { ASSETS, icon } from '../assets';
import { LIVE_EVENT } from '../live';
import { store } from '../store';
import { errorText } from './format';
import { renderScreen } from './screens';
import { TABS, type TabId } from './tabs';
import { mountToast, showToast } from './toast';

export function mountScreens(root: HTMLElement): void {
  mountToast(root);
  const panel = document.createElement('div');
  panel.className = 'panel';
  const nav = document.createElement('nav');
  nav.className = 'nav';
  nav.innerHTML = TABS.map((tab) => `<button data-tab="${tab.id}">${icon('nav-' + tab.id, 20)}${tab.label}</button>`).join('');

  let current: TabId = 'mine';
  const open = (tab: TabId) => {
    current = tab;
    // «Высадка» открывается поверх «Профиля»: подсвечиваем его.
    const active = tab === 'desant' ? 'profile' : tab;
    nav.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      button.classList.toggle('active', button.dataset.tab === active);
    });
    // Фон фракции есть только у «Базы»: у остальных экранов остаётся ровный цвет панели.
    const baseBg = tab === 'base' ? ASSETS[`base-${store.player?.faction ?? ''}`] : undefined;
    panel.style.backgroundImage = baseBg ? `url(${baseBg})` : '';
    if (tab === 'mine') {
      panel.classList.remove('open');
      return;
    }
    panel.classList.add('open');
    void renderScreen(tab, panel).catch((error: unknown) => showToast(errorText(error)));
  };

  nav.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
    button.addEventListener('click', () => open(button.dataset.tab as TabId));
  });
  document.addEventListener('novus:open', (event) => open((event as CustomEvent<TabId>).detail));
  // Котёл и рейтинг меняются на сервере: перерисовываем открытый экран.
  document.addEventListener(LIVE_EVENT, () => {
    if (current !== 'mine') void renderScreen(current, panel).catch((error: unknown) => showToast(errorText(error)));
  });
  // Сервер — источник истины: когда состояние обновилось (пачка тапов, авто-тап, возврат
  // в игру), открытый экран перерисовывается вместе с HUD, и цифры не расходятся.
  let scheduled = false;
  store.subscribe((_player, source) => {
    // Свои ответы экран уже перерисовал сам, а тапы бывают только на шахте.
    if (source !== 'refresh' && source !== 'flush') return;
    if (current === 'mine' || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (current === 'mine') return;
      // Открытый список выбора не закрываем под пальцем из-за фоновой перерисовки.
      const active = document.activeElement;
      if (active instanceof HTMLSelectElement && panel.contains(active)) return;
      void renderScreen(current, panel).catch((error: unknown) => showToast(errorText(error)));
    });
  });
  root.append(panel, nav);
  open('mine');
}
