import './styles.css';
import type { FactionId, PlayerState } from '@novus/shared';
import { request, setToken } from './api';
import { detect } from './platform';
import { store } from './store';

const platform = detect();
platform.ready();

async function boot(): Promise<void> {
  const ui = document.getElementById('ui')!;
  const payload = {
    platform: platform.kind,
    initData: platform.initData,
    vkParams: platform.vkParams,
    devUid: platform.devUid
  };
  // Сервер отвечает 400 «faction required», когда игрок ещё не выбрал фракцию.
  // Любая другая ошибка входа (подпись, сеть) — не повод показывать выбор фракции:
  // игрок выбрал бы фракцию, а вход всё равно не прошёл бы.
  const failure = await request<{ token: string; player: PlayerState }>('POST', '/api/auth', payload)
    .then((data) => {
      setToken(data.token);
      store.setPlayer(data.player);
      return null;
    })
    .catch((error: Error) => error.message);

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
        setToken(data.token);
        store.setPlayer(data.player);
      } catch (error) {
        console.error('auth failed:', error);
        ui.querySelector('#auth-error')!.textContent = 'Не удалось войти. Попробуйте ещё раз.';
      }
    });
  });
}

void boot();
