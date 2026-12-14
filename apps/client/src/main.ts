import Phaser from 'phaser';
import './styles.css';
import type { FactionId, PlayerState } from '@novus/shared';
import { request, setToken } from './api';
import { connectLive } from './live';
import { detect } from './platform';
import { MineScene } from './scenes/MineScene';
import { store } from './store';
import { formatTime } from './ui/format';
import { renderHud, setNextChipWar } from './ui/hud';
import { mountScreens } from './ui/nav';

const platform = detect();
platform.ready();

let chipWarAt = Date.now() + 3600_000;
let started = false;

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
  hud.className = 'hud-root';
  ui.appendChild(hud);
  mountScreens(ui);
  store.subscribe(() => renderHud(hud));
  renderHud(hud);
  new Phaser.Game({
    canvas: document.getElementById('stage') as HTMLCanvasElement,
    type: pickRenderType(),
    // parent — портретная колонка: в режиме RESIZE Phaser берёт размер у родителя.
    scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH, parent: document.getElementById('game') as HTMLElement },
    backgroundColor: '#0b0f1a',
    scene: [new MineScene(platform)]
  });
  window.setInterval(() => {
    const timer = document.getElementById('chipwar-timer');
    if (timer) timer.textContent = formatTime(chipWarAt - Date.now());
  }, 1000);
  const refreshSeason = () => {
    void request<{ nextChipWarAt: number }>('GET', '/api/season')
      .then((data) => {
        chipWarAt = data.nextChipWarAt;
        setNextChipWar(data.nextChipWarAt);
      })
      .catch(() => {});
  };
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
    <div class="screen onboarding">
      <h1>Новус-9</h1>
      <p>Не удалось войти. Перезапустите приложение и попробуйте снова.</p>
      <button data-action="retry">Попробовать снова</button>
    </div>`;
    ui.querySelector('[data-action="retry"]')?.addEventListener('click', () => location.reload());
    return;
  }

  ui.innerHTML = `
    <div class="screen onboarding">
      <h1>Новус-9</h1>
      <p>Выберите фракцию. Выбор нельзя изменить.</p>
      <button data-faction="crystal">Кристалл</button>
      <button data-faction="vortex">Вихрь</button>
      <button data-faction="shadow">Тень</button>
      <p id="auth-error" class="dim"></p>
    </div>`;
  ui.querySelectorAll<HTMLButtonElement>('button[data-faction]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        const data = await request<{ token: string; player: PlayerState }>('POST', '/api/auth', {
          ...payload,
          faction: button.dataset.faction as FactionId
        });
        await enter(data);
      } catch (error) {
        console.error('auth failed:', error);
        ui.querySelector('#auth-error')!.textContent = 'Не удалось войти. Попробуйте ещё раз.';
      }
    });
  });
}

void boot();
