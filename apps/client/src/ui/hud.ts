import { DRILL_RECEIVE_ENERGY, MAX_VEINS, ORE_LEVELS, RADAR_AUTO_SCAN_LEVEL, accrueEnergy, autoTapRate, dailyYield, energyCapacity, quotaProgress, radarBlock, radarEnergyCost, storageCapacity, storageUsed, type OreLevel, type PlayerState } from '@novus/shared';
import { icon } from '../assets';
import { play } from '../audio';
import { serverNow } from '../clock';
import { store } from '../store';
import { factionMark } from './factions';
import { COLOR_NAMES, errorText, formatClock, formatDuration, formatNumber, levelBadge } from './format';
import { publishFreeArea } from './layout';
import { showToast } from './toast';
import { renderWeekStrip, renderWinnerBanner, type MicroSeasonView } from './week';

let nextChipWarAt = serverNow() + 3600_000;
/** Сколько буров было готово к приёму на прошлой отрисовке: по росту играем сигнал. */
let lastPendingDrill = 0;
let microSeason: MicroSeasonView | null = null;

export function setNextChipWar(at: number): void {
  nextChipWarAt = at;
}

/** Недельное состояние из /api/season: полоска дней, таймер бонуса и баннер победителя. */
export function setMicroSeason(info: MicroSeasonView | null): void {
  microSeason = info;
}

/** Пометка авто-тапа на шахте: игрок видит, работает он или стоит, не открывая «Базу». */
function autoTapMark(player: PlayerState): string {
  if (!player.autoTap || autoTapRate(player) === 0) return '';
  // Полное хранилище или пустые жилы: авто-тап стоит, хотя тумблер включён.
  if (storageUsed(player) >= storageCapacity(player) || player.veins.length === 0) {
    return '<span class="autotap off">· авто-тап стоит</span>';
  }
  return `<span class="autotap">· авто-тап ${autoTapRate(player)}/с</span>`;
}

/** Причина, по которой радар сейчас недоступен. */
function radarWhy(player: PlayerState): string {
  const block = radarBlock(player);
  if (block === 'energy') return `Нужно ${radarEnergyCost(player)} энергии`;
  if (block === 'limit') return `Найдено максимум жил: ${MAX_VEINS}`;
  if (block === 'spots') return 'На астероиде нет свободного места';
  return '';
}

export function renderHud(root: HTMLElement): void {
  const player = store.player;
  if (!player) return;
  const nowMs = serverNow();
  const week = renderWeekStrip(nowMs);
  const winnerBanner = renderWinnerBanner(player, microSeason);
  const bonusTimer = microSeason
    ? `<div class="chip c-chip">Бонус дня <b id="bonus-timer">${formatDuration(microSeason.nextBonusAt - nowMs)}</b></div>`
    : '';
  const level = Math.min(player.drill + 1, ORE_LEVELS.length) as OreLevel;
  const full = storageUsed(player) >= storageCapacity(player);
  // Квота закрыта, бур готов: событие редкое и важное — озвучиваем один раз.
  if (player.pendingDrill > lastPendingDrill) play('quota');
  lastPendingDrill = player.pendingDrill;
  // Прогресс квоты текущего уровня: по строке на каждый вид руды.
  const quota = quotaProgress(player, level);
  // Пока игрок не добыл первые пять единиц, объясняем, что делать: подсказка исчезает сама.
  // Если жил не осталось, вместо неё — что запустить радар.
  const minedTotal = Object.values(player.mined).reduce((sum, n) => sum + n, 0);
  const hint =
    player.veins.length === 0
      ? '<div class="hint">Жил нет — запустите радар</div>'
      : minedTotal < 5
        ? '<div class="hint">Тапайте по жилам — руда идёт в квоту</div>'
        : '';
  const radarBlocked = radarBlock(player);
  const drillCost = DRILL_RECEIVE_ENERGY[player.pendingDrill] ?? 0;
  // Энергия копится непрерывно, а состояние приходит опросом: иначе кнопка отстаёт до 3 с.
  const energy = accrueEnergy(player, nowMs).energy;
  const canReceiveDrill = player.pendingDrill > player.drill && energy >= drillCost;
  const drillWhy = canReceiveDrill
    ? `Стоимость: ${formatNumber(drillCost)} энергии`
    : `Нужно ${formatNumber(drillCost)} энергии — не хватает ${formatNumber(drillCost - energy)}`;
  root.innerHTML = `
    <div class="hud">
      <div class="hud-top">
        <button class="chip chip-button c-btn c-btn--dark" data-action="desant">Чип-война <b id="chipwar-timer">${formatClock(nextChipWarAt - serverNow())}</b></button>
        <div class="chip c-chip">Энергия <b>${formatNumber(player.energy)}</b>/${formatNumber(energyCapacity(player))}</div>
        <div class="chip c-chip">Лимит <b>${Math.round(dailyYield(player) * 100)}%</b></div>
        <div class="chip c-chip">Хранилище <b>${formatNumber(storageUsed(player))}</b>/${formatNumber(storageCapacity(player))}</div>
        ${bonusTimer}
      </div>
      <div class="hud-quota c-panel c-panel--hud" data-faction="${player.faction}">
        ${week}
        ${winnerBanner}
        ${hint}
        <div class="quota-title">${factionMark(player.faction, 14)}Руда ${levelBadge(level)} · бур ${player.drill}${autoTapMark(player)}</div>
        ${quota
          .map(
            (p) =>
              `<div class="quota-row"><span>${icon(`ore-${p.color}-${level}`, 12)}${COLOR_NAMES[p.color]}</span><i class="bar"><i style="width:${(p.have / p.need) * 100}%"></i></i><b>${p.have}/${p.need}</b></div>`
          )
          .join('')}
        <div class="radar-row">
          <button class="radar c-btn c-btn--dark" data-action="radar" ${radarBlocked ? 'disabled' : ''}>Радар: найти жилу (${radarEnergyCost(player)} энергии)</button>
          <div class="radar-count">Жилы: ${player.veins.length}/${MAX_VEINS}${player.radar >= RADAR_AUTO_SCAN_LEVEL ? (player.autoScan ? ' · авто-скан' : ' · авто выкл') : ''}</div>
        </div>
        ${radarBlocked ? `<div class="dim why">${radarWhy(player)}</div>` : ''}
        ${player.drillReadyAt > 0
          ? `<button class="drill-ready c-btn c-btn--gold c-btn--block" disabled>Установка бура · ${formatDuration(player.drillReadyAt - serverNow())}</button>`
          : player.pendingDrill > player.drill
            ? `<button class="drill-ready c-btn c-btn--gold c-btn--block" data-action="receive" ${canReceiveDrill ? '' : 'disabled'}>Принять бур через телепорт</button><div class="dim why">${drillWhy}</div>`
            : ''}
        ${full ? '<div class="warn">Хранилище полно — добыча стоит</div>' : ''}
      </div>
    </div>`;
  root.querySelector('[data-action="receive"]')?.addEventListener('click', () => {
    void store.run('/api/teleport/receive-drill', {}).catch((error: unknown) => showToast(errorText(error)));
  });
  root.querySelector('[data-action="radar"]')?.addEventListener('click', () => {
    void store
      .run('/api/radar', {})
      .then((data: { player?: PlayerState }) => {
        const veins = data?.player?.veins ?? [];
        const found = veins[veins.length - 1];
        if (!found) return;
        play('radar');
        if (found.big) {
          // Большая жила — редкая находка: зелёный тост и отдельный сигнал успеха.
          showToast(`Радар нашёл большую жилу: ${found.maxTaps} тапов`, 'ok');
        } else if (found.color) {
          showToast(`Радар нашёл цветную жилу (${COLOR_NAMES[found.color]}): ${found.maxTaps} тапов`, 'ok');
        } else {
          showToast(`Радар нашёл жилу: ${found.maxTaps} тапов`, 'info');
        }
      })
      .catch((error: unknown) => showToast(errorText(error)));
  });
  root.querySelector('[data-action="desant"]')?.addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('novus:open', { detail: 'desant' }));
  });
  publishFreeArea(root);
}
