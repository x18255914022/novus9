import { ORE_LEVELS, energyCapacity, quotaProgress, storageCapacity, storageUsed, type OreLevel } from '@novus/shared';
import { icon } from '../assets';
import { store } from '../store';
import { COLOR_NAMES, errorText, formatNumber, formatTime, levelBadge } from './format';
import { publishFreeArea } from './layout';
import { showToast } from './toast';

let nextChipWarAt = Date.now() + 3600_000;

export function setNextChipWar(at: number): void {
  nextChipWarAt = at;
}

export function renderHud(root: HTMLElement): void {
  const player = store.player;
  if (!player) return;
  const level = Math.min(player.drill + 1, ORE_LEVELS.length) as OreLevel;
  const full = storageUsed(player) >= storageCapacity(player);
  // Полоса бура: общий прогресс квоты текущего уровня — сумма добытого к сумме нужного.
  const quota = quotaProgress(player, level);
  const quotaHave = quota.reduce((sum, row) => sum + row.have, 0);
  const quotaNeed = quota.reduce((sum, row) => sum + row.need, 0);
  root.innerHTML = `
    <div class="hud">
      <div class="hud-top">
        <button class="chip" data-action="desant">ЧВ через <b id="chipwar-timer">${formatTime(nextChipWarAt - Date.now())}</b></button>
        <div class="chip">Энергия <b>${formatNumber(player.energy)}</b>/${formatNumber(energyCapacity(player))}</div>
        <div class="chip">Хранилище <b>${formatNumber(storageUsed(player))}</b>/${formatNumber(storageCapacity(player))}</div>
      </div>
      <div class="hud-quota">
        <div class="quota-title">Руда ${levelBadge(level)} · бур ${player.drill}</div>
        <div class="quota-progress" id="drill-progress"><i style="width:${quotaNeed > 0 ? Math.min(100, (quotaHave / quotaNeed) * 100) : 0}%"></i></div>
        ${quota
          .map(
            (p) =>
              `<div class="quota-row"><span>${icon('ore-' + p.color, 12)}${COLOR_NAMES[p.color]}</span><i class="bar"><i style="width:${(p.have / p.need) * 100}%"></i></i><b>${p.have}/${p.need}</b></div>`
          )
          .join('')}
        ${player.pendingDrill > player.drill ? '<button class="drill-ready" data-action="receive">Принять бур через телепорт</button>' : ''}
        ${full ? '<div class="warn">Хранилище полно — добыча стоит</div>' : ''}
      </div>
    </div>`;
  root.querySelector('[data-action="receive"]')?.addEventListener('click', () => {
    void store.run('/api/teleport/receive-drill', {}).catch((error: unknown) => showToast(errorText(error)));
  });
  root.querySelector('[data-action="desant"]')?.addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('novus:open', { detail: 'desant' }));
  });
  publishFreeArea(root);
}
