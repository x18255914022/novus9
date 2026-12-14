import { LIVE_EVENT } from '../live';
import { renderScreen } from './screens';
import { TABS, type TabId } from './tabs';

export function mountScreens(root: HTMLElement): void {
  const panel = document.createElement('div');
  panel.className = 'panel';
  const nav = document.createElement('nav');
  nav.className = 'nav';
  nav.innerHTML = TABS.map((tab) => `<button data-tab="${tab.id}">${tab.label}</button>`).join('');

  let current: TabId = 'mine';
  const open = (tab: TabId) => {
    current = tab;
    if (tab === 'mine') {
      panel.classList.remove('open');
      return;
    }
    panel.classList.add('open');
    void renderScreen(tab, panel).catch(() => {});
  };

  nav.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
    button.addEventListener('click', () => open(button.dataset.tab as TabId));
  });
  document.addEventListener('novus:open', (event) => open((event as CustomEvent<TabId>).detail));
  // Котёл и рейтинг меняются на сервере: перерисовываем открытый экран.
  document.addEventListener(LIVE_EVENT, () => {
    if (current !== 'mine') void renderScreen(current, panel).catch(() => {});
  });
  root.append(panel, nav);
}
