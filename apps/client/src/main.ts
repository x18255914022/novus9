import Phaser from 'phaser';
import './styles/fonts.css';
import './styles.css';
import { FACTIONS, FACTION_NAMES, UI_COLORS, WEAPONS, type FactionId, type PlayerState } from '@novus/shared';
import { request, setToken } from './api';
import { serverNow } from './clock';
import { connectLive } from './live';
import { detect } from './platform';
import { MineScene } from './scenes/MineScene';
import { hideSplash } from './splash';
import { store } from './store';
import { FACTION_EPITHETS, factionMark } from './ui/factions';
import { formatClock, formatDuration } from './ui/format';
import { renderHud, setMicroSeason, setNextChipWar } from './ui/hud';
import type { MicroSeasonView } from './ui/week';
import { mountScreens } from './ui/nav';

const platform = detect();
platform.ready();

let chipWarAt = serverNow() + 3600_000;
let bonusAt = serverNow();
let started = false;
/** Момент старта модуля: отсчёт минимальной паузы сплэша (см. splash.ts). */
const splashShownAt = performance.now();

/** Прячет стартовый сплэш из index.html: первый экран уже нарисован. */
function dismissSplash(): void {
  hideSplash(document.getElementById('splash'), splashShownAt);
}

/**
 * Phaser не выбирает рендерер сам, если canvas пришёл из разметки: CreateRenderer
 * требует явный renderType. Берём WebGL, когда он есть, иначе Canvas — сцена
 * рисуется процедурно и работает на обоих.
 */
function pickRenderType(): number {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return gl ? Phaser.WEBGL : Phaser.CANVAS;
  } catch {
    return Phaser.CANVAS;
  }
}

function startGame(): void {
  if (started) return;
  started = true;
  const ui = document.getElementById('ui')!;
  ui.innerHTML = '';
  const hud = document.createElement('div');
  ui.appendChild(hud);
  mountScreens(ui);
  store.subscribe(() => renderHud(hud));
  renderHud(hud);
  const game = new Phaser.Game({
    canvas: document.getElementById('stage') as HTMLCanvasElement,
    type: pickRenderType(),
    // pixelArt = antialias: false + roundPixels: true: nearest-neighbor вместо билинейного
    // сглаживания. Иначе астероид 256×256 при дробном масштабе мылится, хотя иконки в DOM
    // остаются резкими (image-rendering: pixelated).
    pixelArt: true,
    // Слушать ввод только на канвасе: иначе нажатие кнопки интерфейса поверх шахты
    // («Переработать», «Улучшить» и т.п.) заодно тапает жилу, спрятанную под панелью.
    input: { windowEvents: false },
    // parent — портретная колонка: в режиме RESIZE Phaser берёт размер у родителя.
    scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH, parent: document.getElementById('game') as HTMLElement },
    backgroundColor: UI_COLORS.canvas,
    scene: [new MineScene(platform)]
  });
  // Сплэш гаснет, когда Phaser поднял сцену (и не раньше минимальной паузы).
  if (game.isBooted) dismissSplash();
  else game.events.once(Phaser.Core.Events.READY, dismissSplash);
  // Страховка: если событие готовности не пришло, сплэш всё равно не должен залипнуть.
  window.setTimeout(dismissSplash, 3000);
  window.setInterval(() => {
    const timer = document.getElementById('chipwar-timer');
    if (timer) timer.textContent = formatClock(chipWarAt - serverNow());
    const bonus = document.getElementById('bonus-timer');
    if (bonus) bonus.textContent = formatDuration(bonusAt - serverNow());
  }, 1000);
  const refreshSeason = () => {
    void request<{ nextChipWarAt: number; microSeason?: MicroSeasonView }>('GET', '/api/season')
      .then((data) => {
        chipWarAt = data.nextChipWarAt;
        setNextChipWar(data.nextChipWarAt);
        setMicroSeason(data.microSeason ?? null);
        bonusAt = data.microSeason?.nextBonusAt ?? bonusAt;
        if (store.player) renderHud(hud);
      })
      .catch(() => {});
  };
  // Авто-тап и реактор считает сервер: пока игрок смотрит на шахту и сам не тапает,
  // состояние подтягиваем сами. Опрос идёт и с выключенным авто-тапом: энергия
  // копится, и кнопка радара должна включаться без перезагрузки.
  window.setInterval(() => {
    if (document.visibilityState !== 'visible' || !store.idle) return;
    void store.refresh().catch(() => {});
  }, 3000);
  // Возвращение в игру (вкладка, мини-приложение): состояние берём с сервера — за время
  // в фоне выросли энергия и могли появиться приказы. Обрыв обновления игроку не показываем.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    void store.refresh().catch((error: unknown) => console.error('state refresh failed:', error));
  });
  refreshSeason();
  connectLive(refreshSeason);
}

/** Вход завершён: токен есть, состояние сразу сверяется с сервером, затем поднимается игра. */
async function enter(data: { token: string; player: PlayerState }): Promise<void> {
  setToken(data.token);
  store.setPlayer(data.player);
  await store.refresh().catch((error: unknown) => console.error('state refresh failed:', error));
  startGame();
}

async function boot(): Promise<void> {
  const ui = document.getElementById('ui')!;
  const payload = {
    platform: platform.kind,
    initData: platform.initData,
    vkParams: platform.vkParams,
    devUid: platform.devUid
  };
  // Логика входа из Task 11 сохраняется: выбор фракции показывается только на
  // «faction required», любая другая ошибка входа ведёт на экран ошибки.
  let failure: string | null = null;
  try {
    await enter(await request<{ token: string; player: PlayerState }>('POST', '/api/auth', payload));
  } catch (error) {
    failure = (error as Error).message;
  }

  if (failure === null) return;

  if (failure !== 'faction required') {
    console.error('auth failed:', failure);
    ui.innerHTML = `
    <div class="onboarding">
      <h1 class="c-title--hero">Новус-9</h1>
      <p>Не удалось войти. Перезапустите приложение и попробуйте снова.</p>
      <button class="c-btn c-btn--primary c-btn--block" data-action="retry">Попробовать снова</button>
    </div>`;
    ui.querySelector('[data-action="retry"]')?.addEventListener('click', () => location.reload());
    dismissSplash();
    return;
  }

  // Выбор необратим, поэтому у каждой фракции видно, чем она отличается, а сам выбор
  // подтверждается отдельной кнопкой: случайный промах пальцем не решает судьбу игрока.
  // Тело панели прокручивается на коротких экранах, а кнопка подтверждения всегда
  // остаётся внизу: выбор фракции не должен требовать прокрутки до кнопки.
  ui.innerHTML = `
    <div class="onboarding">
      <div class="onboarding-body">
        <h1 class="c-title--hero">Новус-9</h1>
        <p>Выберите фракцию. От неё зависит, какое оружие вы сможете купить и за какой котёл будете сражаться.</p>
        ${FACTIONS.map(
          (id) => `<button class="c-panel faction-card" data-faction="${id}" aria-pressed="false">
            ${factionMark(id, 44)}
            <span class="faction-card-body">
              <b>${FACTION_NAMES[id]}</b>
              <span class="faction-epithet">${FACTION_EPITHETS[id]}</span>
              <span class="dim">Оружие: ${WEAPONS.filter((w) => w.faction === id).map((w) => w.name).join(', ')}</span>
            </span>
          </button>`
        ).join('')}
      </div>
      <div class="onboarding-foot">
        <p class="dim">Выбор нельзя изменить.</p>
        <button class="c-btn c-btn--gold c-btn--block" data-action="confirm" disabled>Подтвердить выбор</button>
        <p id="auth-error" class="dim"></p>
      </div>
    </div>`;
  const factionButtons = [...ui.querySelectorAll<HTMLButtonElement>('button[data-faction]')];
  const confirm = ui.querySelector<HTMLButtonElement>('[data-action="confirm"]')!;
  let chosen: FactionId | null = null;
  for (const button of factionButtons) {
    button.addEventListener('click', () => {
      chosen = button.dataset.faction as FactionId;
      for (const other of factionButtons) other.setAttribute('aria-pressed', String(other === button));
      confirm.disabled = false;
      confirm.textContent = `Подтвердить: ${FACTION_NAMES[chosen]}`;
    });
  }
  confirm.addEventListener('click', async () => {
    if (!chosen) return;
    confirm.disabled = true;
    try {
      const data = await request<{ token: string; player: PlayerState }>('POST', '/api/auth', { ...payload, faction: chosen });
      await enter(data);
    } catch (error) {
      console.error('auth failed:', error);
      ui.querySelector('#auth-error')!.textContent = 'Не удалось войти. Попробуйте ещё раз.';
      confirm.disabled = false;
    }
  });
  dismissSplash();
}

void boot();
