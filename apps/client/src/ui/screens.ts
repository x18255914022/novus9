import {
  ALL_COLORS,
  AUTO_PROCESS_INTERVAL_MIN,
  BASE_AUTOTAP_RATE,
  COMMAND_ENERGY_COST,
  COMM_INTERVAL_MIN,
  COMM_SLOTS,
  DAY_MS,
  DEPOSIT_WINDOW_MS,
  ENHANCER_DESCRIPTIONS,
  FACTION_NAMES,
  MAX_BUILD_LEVEL,
  MAX_DRILL_LEVEL,
  MAX_ENHANCER_LEVEL,
  ORE_LEVELS,
  PROCESS_BATCH,
  PROCESSOR_BRANCHES,
  PROCESS_STATION_CHANCE_PER_LEVEL,
  RADAR_AUTO_SCAN_LEVEL,
  RADAR_MAX_LEVEL,
  REACTOR_CAPACITY,
  REACTOR_GEN_PER_HOUR,
  SEASON_DRILL5_TARGET,
  SMELT_RATE,
  STORAGE_CAPACITY,
  TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND,
  accrueEnergy,
  autoTapRate,
  buildLevel,
  canAffordUpgrade,
  canSmelt,
  contractProgress,
  energyCapacity,
  isBuilding,
  oreKey,
  processChance,
  radarEnergyCost,
  radarScanCost,
  radarUpgradeCost,
  slotCount,
  storageCapacity,
  storageUsed,
  upgradeCostFor,
  type Enhancer,
  type FactionId,
  type OreColor,
  type OreLevel,
  type OreRequirement,
  type PlayerState,
  type ProcessorBranch,
  type StructureId,
  type UpgradeCost
} from '@novus/shared';
import { request } from '../api';
import { icon } from '../assets';
import { play } from '../audio';
import { serverNow } from '../clock';
import { getSettings, updateSettings, type Settings } from '../settings';
import { store } from '../store';
import { FACTION_EPITHETS, factionMark } from './factions';
import { COLOR_NAMES, errorText, escapeHtml, formatDuration, formatNumber, formatTime, levelBadge } from './format';
import { BASE_BUILDING_NAMES, BaseSceneView, type BaseBuilding } from './baseScene';
import { COMMAND_KIND_NAMES, ENHANCER_NAMES, STRUCTURE_HINT, STRUCTURE_NAMES, factionName, factionWeapons, structureList, type TabId } from './tabs';
import { showToast } from './toast';
import { renderWeekSummary, type MicroSeasonView } from './week';

interface FactionRow {
  id: FactionId;
  pot: number;
  seasonScore: number;
  drill5Count: number;
}

interface RankRow {
  faction: FactionId;
  place: number;
  score: number;
  multiplier: number;
}

/** Данные экрана, которых нет в состоянии игрока: приходят с сервера. */
interface ScreenData {
  factions?: FactionRow[];
  ranking?: RankRow[];
  depositOpen?: boolean;
  /** Активная вкладка экрана «База»: сцена, автоматизация или карта улучшений. */
  baseTab?: 'scene' | 'automation' | 'map';
  /** Здание, выбранное на сцене: его карточка открывается в шторке. */
  baseBuilding?: BaseBuilding | null;
  seasonState?: string;
  nextChipWarAt?: number;
  microSeason?: MicroSeasonView;
  token?: string;
  place?: number;
  multiplier?: number;
  final?: boolean;
  secondGameUrl?: string;
  gapText?: string;
}

/** Номер последнего рендера: устаревший ответ не должен перерисовывать экран. */
let renderSeq = 0;

/** Сцена базы: экземпляр и канвас, к которому он привязан. */
let sceneView: BaseSceneView | null = null;
let sceneCanvas: HTMLCanvasElement | null = null;

const DEPOSIT_HOURS = Math.round(DEPOSIT_WINDOW_MS / 3_600_000);

function structureEffect(id: StructureId, level: number): string {
  if (id === 'storage') return `${STORAGE_CAPACITY[level]}`;
  if (id === 'reactor') return `${REACTOR_GEN_PER_HOUR[level]} эн/ч, ёмкость ${REACTOR_CAPACITY[level]}`;
  if (id === 'comm') return `слотов ${COMM_SLOTS[level]}, раз в ${COMM_INTERVAL_MIN[level]} мин`;
  return `до ${TELEPORT_MAX_SEND[level]} руды, ${TELEPORT_ENERGY_PER_UNIT[level]} энергии за единицу`;
}

/** Цена улучшения одной строкой: основная руда и, со второго шага, второстепенная. */
function costText(cost: UpgradeCost): string {
  const part = (r: OreRequirement) => `${r.amount} ${COLOR_NAMES[r.color]} +${r.level}`;
  return cost.secondary ? `${part(cost.main)} + ${part(cost.secondary)}` : part(cost.main);
}

/** Сколько руды уже есть по каждой части цены: объяснение недоступной кнопки. */
function costWhy(player: PlayerState, cost: UpgradeCost): string {
  const part = (r: OreRequirement) => `${player.stock[oreKey(r.level, r.color)] ?? 0} из ${r.amount} ${COLOR_NAMES[r.color]} +${r.level}`;
  return `Есть ${part(cost.main)}${cost.secondary ? ` и ${part(cost.secondary)}` : ''}`;
}

/** Сколько единиц не хватает до нужного количества: для объяснения отключённой кнопки. */
function missing(have: number, need: number): number {
  return Math.max(0, need - have);
}

/** Что сейчас делает авто-тап: скорость и причина, по которой он может стоять. */
function autoTapWhy(player: PlayerState): string {
  const rate = autoTapRate(player);
  // Скорость нулевая — тумблер заблокирован: включить то, что не работает, нельзя.
  if (rate === 0) return `Наденьте усилитель «${ENHANCER_NAMES.flow}» — без него авто-тап не работает`;
  if (!player.autoTap) return 'Выключен';
  if (storageUsed(player) >= storageCapacity(player)) return `Хранилище полно — авто-тап стоит, скорость ${rate} в секунду`;
  if (player.veins.length === 0) return `Нет жил — запустите радар на шахте, скорость ${rate} в секунду`;
  const extra = rate - BASE_AUTOTAP_RATE;
  return extra > 0
    ? `${rate} в секунду: ${BASE_AUTOTAP_RATE} базовая, ещё ${extra} от «${ENHANCER_NAMES.flow}» — тратится только жила`
    : `${rate} в секунду, энергии не тратит`;
}

/** Что делает авто-скан жил и почему тумблер может быть недоступен. */
function autoScanWhy(player: PlayerState): string {
  if (player.radar < RADAR_AUTO_SCAN_LEVEL) {
    return `Откроется на ${RADAR_AUTO_SCAN_LEVEL} уровне радара — улучшение во вкладке «Сцена»`;
  }
  if (!player.autoScan) return 'Выключен — жилы ищутся только вручную';
  return `Радар сам ищет жилы за ${radarEnergyCost(player)} энергии, пока есть энергия и место`;
}

/** Переключатель вкладок внутри экрана «База». */
function baseTabs(active: 'scene' | 'automation' | 'map'): string {
  return `<div class="subtabs c-tabs">
    <button class="c-tab" data-base-tab="scene" aria-pressed="${active === 'scene'}">Сцена</button>
    <button class="c-tab" data-base-tab="automation" aria-pressed="${active === 'automation'}">Автоматизация</button>
    <button class="c-tab" data-base-tab="map" aria-pressed="${active === 'map'}">${icon('upgrade-map', 16)}Карта</button>
  </div>`;
}

const ROMAN_STEPS = ['', 'I', 'II', 'III', 'IV', 'V'];

/** Шкала уровней на карте улучшений: пройденные, текущий и закрытые. */
function levelTrack(current: number, max: number): string {
  return Array.from({ length: max }, (_, index) => {
    const level = index + 1;
    const state = level < current ? 'done' : level === current ? 'current' : 'locked';
    return `<span class="map-step" data-state="${state}">${ROMAN_STEPS[level] ?? level}</span>`;
  }).join('');
}

/** Узел карты улучшений: шапка, шкала уровней, текущий и следующий эффект, кнопка улучшения. */
function mapNode(node: { title: string; level: number; max: number; current: string; next?: string; button: string; why?: string }): string {
  return `<div class="card c-panel map-node">
    <div class="map-head"><b>${node.title}</b><span class="map-level">ур. ${node.level}/${node.max}</span></div>
    <div class="map-track">${levelTrack(node.level, node.max)}</div>
    <div class="dim">Сейчас: ${node.current}</div>
    <div class="dim">${node.next ? `Далее: ${node.next}` : 'Максимальный уровень'}</div>
    ${node.button}
    ${node.why ? `<div class="dim why">${node.why}</div>` : ''}
  </div>`;
}

/** Сколько выбранной руды есть и хватает ли на партию: цифра нужна прямо у кнопки. */
function processWhy(player: PlayerState): string {
  const have = player.stock[oreKey(processLevel, processColor)] ?? 0;
  const chance = Math.round(processChance(processLevel, processColor, player.processor.auto) * 100);
  const tail = have >= PROCESS_BATCH ? '' : ` — не хватает ${missing(have, PROCESS_BATCH)}`;
  return `Шанс ${chance}% · Есть ${have} из ${PROCESS_BATCH} ${COLOR_NAMES[processColor]} +${processLevel}${tail}`;
}

/** Карточка ветки станции переработки: уровень, эффект, таймер стройки и цена. */
function branchCard(player: PlayerState, branch: ProcessorBranch): string {
  const target = branch === 'auto' ? 'processor-auto' : 'processor-smelt';
  const level = buildLevel(player, target);
  const cost = upgradeCostFor(player, target);
  const building = isBuilding(player, target);
  const maxLevel = MAX_BUILD_LEVEL[target];
  const effect = branch === 'auto'
    ? `+${Math.round(PROCESS_STATION_CHANCE_PER_LEVEL * level * 100)}% к шансу, попытка раз в ${AUTO_PROCESS_INTERVAL_MIN[level]} мин`
    : level >= maxLevel ? 'открыты все ступени +1→+5' : `открыто до +${level}→+${level + 1}`;
  return `<div class="card c-panel"><b>${branch === 'auto' ? 'Авто-переработка' : 'Переплавка'}</b> · ур. ${level}/${maxLevel}
    <div class="dim">${effect}</div>
    <button class="c-btn c-btn--primary c-btn--text" data-branch-upgrade="${branch}" ${!building && cost && canAffordUpgrade(player, target) ? '' : 'disabled'}>${building ? `Строится · ${formatDuration((player.buildReadyAt[target] ?? 0) - serverNow())}` : cost ? `Улучшить: ${costText(cost)}` : 'Максимальный уровень'}</button>
    ${!building && cost ? `<div class="dim why">${costWhy(player, cost)}</div>` : ''}</div>`;
}

/** Что выбрано для авто-переработки: готовая руда или режим «самый обильный». */
function autoChoiceText(player: PlayerState): string {
  const choice = player.autoProcess;
  if (!choice) return 'не настроен';
  if ('mode' in choice) return 'авто: самый обильный вид руды';
  return `+${choice.level} ${COLOR_NAMES[choice.color]}`;
}

/** Причина, по которой переплавка сейчас недоступна, или что она даст. */
function smeltWhy(player: PlayerState, level: OreLevel, color: OreColor): string {
  const open = Math.min(MAX_BUILD_LEVEL['processor-smelt'], player.processor.smelt);
  if (level > open) return `Ступень +${level}→+${level + 1} закрыта — улучшите «Переплавку»`;
  const have = player.stock[oreKey(level, color)] ?? 0;
  if (have < SMELT_RATE) return `Нужно ${SMELT_RATE} ${COLOR_NAMES[color]} +${level} — не хватает ${missing(have, SMELT_RATE)}`;
  return `Готово: ${SMELT_RATE} ${COLOR_NAMES[color]} +${level} → 1 ${COLOR_NAMES[color]} +${level + 1}`;
}

/**
 * Склад руды: по строке на уровень, в строке только те цвета, которых больше нуля.
 * Показывается там, где руда тратится или сдаётся: «База» и «Связь».
 */
function stockBlock(player: PlayerState): string {
  const rows: string[] = [];
  for (const level of ORE_LEVELS) {
    const parts = ALL_COLORS.map((color) => ({ color, have: player.stock[oreKey(level, color)] ?? 0 })).filter((p) => p.have > 0);
    if (parts.length === 0) continue;
    rows.push(
      `<div class="stock-row">${levelBadge(level)}${parts
        .map((p) => `<span class="stock-item">${icon(`ore-${p.color}-${level}`, 12)}${formatNumber(p.have)}</span>`)
        .join('')}</div>`
    );
  }
  if (rows.length === 0) return '<div class="card c-panel stock"><b>Склад</b><div class="dim">Пока пуст — добудьте руду на шахте</div></div>';
  return `<div class="card c-panel stock"><b>Склад</b>${rows.join('')}</div>`;
}

/** Выбор в селектах «Переработки»: переживает перерисовки экрана «База». */
let processLevel: OreLevel = 1;
let processColor: OreColor = 'red';
/** Выбор переплавки: переживает перерисовки экрана «База». */
let smeltLevel: OreLevel = 1;
let smeltColor: OreColor = 'red';
/** Активная вкладка «Базы»: переживает перерисовки и возврат на экран. */
let baseTab: 'scene' | 'automation' | 'map' = 'scene';
/** Здание, выбранное тапом на сцене: пока не выбрано — шторка показывает подсказку. */
let baseBuilding: BaseBuilding | null = null;

/** Хватает ли выбранной руды на партию: только для показа кнопки, списание считает сервер. */
function canProcessOre(player: PlayerState, level: OreLevel, color: OreColor): boolean {
  return (player.stock[oreKey(level, color)] ?? 0) >= PROCESS_BATCH;
}

function firstFreeSlot(player: PlayerState): number | null {
  for (let slot = 0; slot < slotCount(player); slot++) {
    if (!player.enhancers.some((e) => e.slot === slot)) return slot;
  }
  return null;
}


/** Карточка здания базы: уровень, эффект, кнопка улучшения и причина отказа. */
function structureCard(player: PlayerState, id: StructureId): string {
  const level = player.structures[id];
  const cost = upgradeCostFor(player, id);
  const building = isBuilding(player, id);
  const can = canAffordUpgrade(player, id) && !building;
  return `<div class="card c-panel">
    <b>${icon('structure-' + id, 20)}${STRUCTURE_NAMES[id]}</b> · ур. ${level}
    <div class="dim">${STRUCTURE_HINT[id]}: ${structureEffect(id, level)}</div>
    <button class="c-btn c-btn--primary c-btn--text" data-upgrade="${id}" ${can ? '' : 'disabled'}>${building ? `Строится · ${formatDuration((player.buildReadyAt[id] ?? 0) - serverNow())}` : cost ? `Улучшить: ${costText(cost)}` : 'Максимальный уровень'}</button>
    ${building ? '<div class="dim why">Идёт строительство</div>' : cost ? `<div class="dim why">${costWhy(player, cost)}</div>` : ''}
  </div>`;
}

/** Карточка радара: сколько стоит улучшение, что он даёт и хватает ли руды. */
function radarCard(player: PlayerState): string {
  const cost = radarUpgradeCost(player);
  const have = cost ? player.stock[oreKey(cost.level, cost.color)] ?? 0 : 0;
  const can = cost !== null && have >= cost.amount;
  const costLabel = cost ? `${cost.amount} ${COLOR_NAMES[cost.color]} +${cost.level}` : '';
  return `<div class="card c-panel">
    <b>${icon('structure-radar', 20)}Радар</b> · ур. ${player.radar}
    <div class="dim">Скан жилы: ${radarEnergyCost(player)} энергии</div>
    ${player.radar < RADAR_MAX_LEVEL ? `<div class="dim">На ${RADAR_MAX_LEVEL} ур.: скан ${radarScanCost(RADAR_MAX_LEVEL)} энергии и авто-скан</div>` : '<div class="dim">Авто-скан включается во вкладке «Автоматизация»</div>'}
    <button class="c-btn c-btn--primary c-btn--text" data-action="upgrade-radar" ${can ? '' : 'disabled'}>${cost ? `Улучшить: ${costLabel}` : 'Максимальный уровень'}</button>
    ${cost ? `<div class="dim why">Есть ${have} из ${cost.amount} ${COLOR_NAMES[cost.color]} +${cost.level}</div>` : ''}
  </div>`;
}

/** Блок телепорта: сколько руды можно отдать в котёл и почему сейчас нельзя. */
function teleportCard(player: PlayerState, depositOpen: boolean): string {
  const maxSend = TELEPORT_MAX_SEND[player.structures.teleport];
  const plannedSend = Math.min(maxSend, storageUsed(player));
  const sendEnergy = plannedSend * TELEPORT_ENERGY_PER_UNIT[player.structures.teleport];
  // Энергия копится непрерывно, а состояние приходит опросом: кнопка не должна отставать до 3 с.
  const enoughEnergy = accrueEnergy(player, serverNow()).energy >= sendEnergy;
  const canSend = depositOpen && plannedSend > 0 && enoughEnergy;
  const why = !depositOpen
    ? `Окно сдачи закрыто — откроется за ${DEPOSIT_HOURS} ч. до ЧВ`
    : plannedSend === 0
      ? 'На складе нет руды'
      : !enoughEnergy
        ? `Нужно ${formatNumber(sendEnergy)} энергии на отправку ${plannedSend} руды`
        : 'Окно сдачи открыто';
  return `<div class="card c-panel">
    <button class="c-btn c-btn--gold c-btn--block c-btn--text" data-action="send" ${canSend ? '' : 'disabled'}>Отправить до ${maxSend} руды в котёл</button>
    <div class="dim">На складе: ${formatNumber(storageUsed(player))} руды</div>
    <div class="dim">${why}</div>
  </div>`;
}

/** Станция переработки: обе ветки, авто-переработка, переплавка и ручная переработка. */
function processorCard(player: PlayerState): string {
  const autoPick = player.autoProcess && !('mode' in player.autoProcess) ? player.autoProcess : null;
  const autoLevel = autoPick?.level ?? processLevel;
  const autoColor = autoPick?.color ?? processColor;
  const smeltLevels = Math.min(MAX_BUILD_LEVEL['processor-smelt'], player.processor.smelt);
  const canSmeltNow = canSmelt(player, smeltLevel, smeltColor);
  return `
    ${PROCESSOR_BRANCHES.map((branch) => branchCard(player, branch)).join('')}
    <div class="card c-panel">
      <b>Настройка авто-переработки</b>
      <div class="dim">Сейчас: ${autoChoiceText(player)}</div>
      <select id="auto-level">${ORE_LEVELS.map((l) => `<option value="${l}"${l === autoLevel ? ' selected' : ''}>+${l}</option>`).join('')}</select>
      <select id="auto-color">${ALL_COLORS.map((c) => `<option value="${c}"${c === autoColor ? ' selected' : ''}>${COLOR_NAMES[c]}</option>`).join('')}</select>
      <button class="c-btn c-btn--primary" data-action="auto-process">Настроить авто</button>
      <button class="c-btn c-btn--dark" data-action="auto-mode">Авто: самый обильный</button>
    </div>
    <div class="card c-panel">
      <b>Переплавка руды</b>
      <select id="smelt-level">${Array.from({ length: smeltLevels }, (_, i) => (i + 1) as OreLevel).map((l) => `<option value="${l}"${l === smeltLevel ? ' selected' : ''}>+${l}</option>`).join('')}</select>
      <select id="smelt-color">${ALL_COLORS.map((c) => `<option value="${c}"${c === smeltColor ? ' selected' : ''}>${COLOR_NAMES[c]}</option>`).join('')}</select>
      <button class="c-btn c-btn--primary" data-action="smelt" ${canSmeltNow ? '' : 'disabled'}>Переплавить ${SMELT_RATE} → 1</button>
      <div class="dim why" id="smelt-reason">${smeltWhy(player, smeltLevel, smeltColor)}</div>
    </div>
    <div class="card c-panel">
      <b>Ручная переработка</b>
      <select id="process-level">${ORE_LEVELS.map((l) => `<option value="${l}"${l === processLevel ? ' selected' : ''}>+${l}</option>`).join('')}</select>
      <select id="process-color">${ALL_COLORS.map((c) => `<option value="${c}"${c === processColor ? ' selected' : ''}>${COLOR_NAMES[c]}</option>`).join('')}</select>
      <button class="c-btn c-btn--primary" data-action="process" ${canProcessOre(player, processLevel, processColor) ? '' : 'disabled'}>Переработать ${PROCESS_BATCH}</button>
      <div class="dim why" id="process-reason">${processWhy(player)}</div>
      <div class="dim">Усилителей: ${player.enhancers.length}</div>
    </div>`;
}

/**
 * Шторка сцены базы: карточка выбранного здания и склад.
 * Пока здание не выбрано, шторка подсказывает, что по нему надо тапнуть.
 */
function baseSheet(player: PlayerState, building: BaseBuilding | null, depositOpen: boolean): string {
  if (!building) {
    return `<div class="base-sheet">
      <div class="base-sheet__head"><b>${icon('structure-storage', 20)}База</b></div>
      <div class="dim">Тапните по зданию на сцене — здесь откроется его карточка.</div>
      ${stockBlock(player)}
    </div>`;
  }
  const body =
    building === 'processor'
      ? processorCard(player)
      : building === 'radar'
        ? radarCard(player)
        : building === 'teleport'
          ? `${structureCard(player, 'teleport')}${teleportCard(player, depositOpen)}`
          : structureCard(player, building);
  return `<div class="base-sheet">
    <div class="base-sheet__head">
      <b>${icon('structure-' + building, 20)}${BASE_BUILDING_NAMES[building]}</b>
      <button class="c-btn c-btn--dark base-sheet__close" data-action="close-base-sheet">Закрыть</button>
    </div>
    ${body}
    <div class="base-sheet__stock">${stockBlock(player)}</div>
  </div>`;
}

export function html(player: PlayerState, tab: TabId, extra: ScreenData): string {
  if (tab === 'base') {
    const activeBaseTab = extra.baseTab ?? 'scene';
    const header = `<h2>База</h2>${baseTabs(activeBaseTab)}`;
    if (activeBaseTab === 'map') {
      const nodes = structureList(player).map((s) => {
        const cost = upgradeCostFor(player, s.id);
        const building = isBuilding(player, s.id);
        const can = canAffordUpgrade(player, s.id) && !building;
        return mapNode({
          title: `${icon('structure-' + s.id, 20)}${s.name}`,
          level: s.level,
          max: MAX_BUILD_LEVEL[s.id],
          current: structureEffect(s.id, s.level),
          next: cost ? structureEffect(s.id, s.level + 1) : undefined,
          button: `<button class="c-btn c-btn--primary c-btn--text" data-upgrade="${s.id}" ${can ? '' : 'disabled'}>${building ? `Строится · ${formatDuration((player.buildReadyAt[s.id] ?? 0) - serverNow())}` : cost ? `Улучшить: ${costText(cost)}` : 'Максимальный уровень'}</button>`,
          why: building ? 'Идёт строительство' : cost ? costWhy(player, cost) : ''
        });
      });
      const radarCost = radarUpgradeCost(player);
      const radarHave = radarCost ? player.stock[oreKey(radarCost.level, radarCost.color)] ?? 0 : 0;
      const radarCan = radarCost !== null && radarHave >= radarCost.amount;
      const radarCostText = radarCost ? `${radarCost.amount} ${COLOR_NAMES[radarCost.color]} +${radarCost.level}` : '';
      nodes.push(
        mapNode({
          title: `${icon('structure-radar', 20)}Радар`,
          level: player.radar,
          max: RADAR_MAX_LEVEL,
          current: `скан жилы ${radarEnergyCost(player)} энергии${player.radar >= RADAR_AUTO_SCAN_LEVEL ? ', авто-скан' : ''}`,
          next: radarCost ? `скан ${radarScanCost(RADAR_MAX_LEVEL)} энергии и авто-скан` : undefined,
          button: `<button class="c-btn c-btn--primary c-btn--text" data-action="upgrade-radar" ${radarCan ? '' : 'disabled'}>${radarCost ? `Улучшить: ${radarCostText}` : 'Максимальный уровень'}</button>`,
          why: radarCost ? `Есть ${radarHave} из ${radarCost.amount} ${COLOR_NAMES[radarCost.color]} +${radarCost.level}` : ''
        })
      );
      return `${header}
      <h3>${icon('upgrade-map', 20)}Карта улучшений</h3>
      <div class="upgrade-map">${nodes.join('')}</div>`;
    }
    if (activeBaseTab === 'automation') {
      const autoScanOn = player.radar >= RADAR_AUTO_SCAN_LEVEL;
      return `
      ${header}
      <h3>Автоматизация</h3>
      <div class="card c-panel"><label class="setting"><input type="checkbox" data-action="autotap" ${player.autoTap ? 'checked' : ''} ${autoTapRate(player) === 0 ? 'disabled' : ''}/> Авто-тап</label>
        <div class="dim why">${autoTapWhy(player)}</div></div>
      <div class="card c-panel"><label class="setting"><input type="checkbox" data-action="autoscan" ${player.autoScan ? 'checked' : ''} ${autoScanOn ? '' : 'disabled'}/> Авто-скан жил</label>
        <div class="dim why">${autoScanWhy(player)}</div></div>`;
    }
    // Сцена: изометрическая база, тап по зданию открывает его карточку в шторке.
    return `
      ${header}
      <div class="base-view">
        <canvas id="base-canvas"></canvas>
        ${baseSheet(player, extra.baseBuilding ?? null, extra.depositOpen === true)}
      </div>`;
  }

  if (tab === 'drill') {
    const freeSlot = firstFreeSlot(player);
    return `
      <h2>${icon('drill-' + Math.max(1, player.drill), 20)}Бур ${player.drill}</h2>
      <h3>Слоты (${slotCount(player)})</h3>
      ${Array.from({ length: slotCount(player) }, (_, slot) => {
        const equipped = player.enhancers.find((e) => e.slot === slot);
        const equippedText = equipped
          ? `${icon(`enhancer-${equipped.type}-${equipped.level}`)}${ENHANCER_NAMES[equipped.type]} ${levelBadge(equipped.level)} <button class="c-btn c-btn--dark" data-unequip="${equipped.id}">Снять</button>`
          : 'пусто';
        return `<div class="card c-panel${equipped ? ` item lvl-${equipped.level}` : ''}">Слот ${slot + 1}: ${equippedText}${
          equipped ? `<div class="dim">${ENHANCER_DESCRIPTIONS[equipped.type]}</div>` : ''
        }</div>`;
      }).join('')}
      <h3>Усилители</h3>
      ${player.enhancers
        .filter((e) => e.slot === null)
        .map((e) => {
          const partner = player.enhancers.some((o) => o.id !== e.id && o.slot === null && o.type === e.type && o.level === e.level);
          const canMerge = partner && e.level < MAX_ENHANCER_LEVEL;
          const mergeWhy = e.level >= MAX_ENHANCER_LEVEL ? 'Максимальный уровень' : partner ? '' : 'Нужен второй такой же усилитель';
          const sameType = player.enhancers.some((o) => o.slot !== null && o.type === e.type);
          const equipWhy = sameType ? 'Такой усилитель уже надет' : freeSlot === null ? 'Нет свободного слота' : '';
          return `<div class="card c-panel item lvl-${e.level}">${icon(`enhancer-${e.type}-${e.level}`)}${ENHANCER_NAMES[e.type]} ${levelBadge(e.level)}
          <div class="dim">${ENHANCER_DESCRIPTIONS[e.type]}</div>
          <button class="c-btn c-btn--primary" data-equip="${e.id}" ${equipWhy ? 'disabled' : ''}>Надеть</button>
          <button class="c-btn c-btn--dark" data-merge="${e.id}" ${canMerge ? '' : 'disabled'}>Слить</button>
          ${equipWhy ? `<div class="dim why">${equipWhy}</div>` : ''}
          ${mergeWhy ? `<div class="dim why">${mergeWhy}</div>` : ''}</div>`;
        })
        .join('') || '<div class="dim">Нет свободных усилителей</div>'}`;
  }

  if (tab === 'comm') {
    const dayLeft = DAY_MS * (player.daily.day + 1) - serverNow();
    const CONTRACT_NAMES = { mine: 'Добыть руду', process: 'Переработать руду', deposit: 'Приказ или сдача руды' } as const;
    return `
      <h2>Связь</h2>
      <div class="dim">Слотов: ${player.commands.length}/${COMM_SLOTS[player.structures.comm]} · энергия ${formatNumber(player.energy)}/${formatNumber(energyCapacity(player))}</div>
      ${stockBlock(player)}
      <div class="card c-panel"><b>Ежедневные контракты</b> · серия ${player.daily.streak} дн. · сброс через ${formatDuration(dayLeft)}
        ${player.daily.contracts.map((c) => {
          const progress = contractProgress(player, c);
          const rewards = [c.rewardEnergy ? `${c.rewardEnergy} энергии` : '', c.rewardRare ? `${c.rewardRare} редкой` : '', c.rewardContribution ? `${c.rewardContribution} вклада` : ''].filter(Boolean).join(', ');
          return `<div class="quota-row"><span>${CONTRACT_NAMES[c.kind]}</span><i class="bar"><i style="width:${Math.min(100, (progress / c.target) * 100)}%"></i></i><b>${Math.floor(progress)}/${c.target}</b>
            ${c.claimed ? '<span class="c-chip c-chip--teal">получено</span>' : `<button class="c-btn c-btn--gold" data-daily-claim="${c.kind}" ${progress >= c.target ? '' : 'disabled'}>Забрать</button>`}
            <div class="dim">Награда: ${rewards}</div></div>`;
        }).join('')}
        ${player.daily.contracts.every((c) => c.claimed) ? '<div class="dim">Дневная норма выполнена</div>' : '<div class="dim">За все три: +300 энергии и серия</div>'}
      </div>
      ${player.commands
        .map((c) => {
          const action = !c.accepted
            ? `<button class="c-btn c-btn--primary" data-accept="${c.id}" ${player.energy >= COMMAND_ENERGY_COST ? '' : 'disabled'}>Принять (${COMMAND_ENERGY_COST} энергии)</button>
               ${player.energy < COMMAND_ENERGY_COST ? `<div class="dim why">Не хватает энергии: ${missing(player.energy, COMMAND_ENERGY_COST)}</div>` : ''}`
            : c.progress >= c.target
              ? `<button class="c-btn c-btn--gold" data-claim="${c.id}">Забрать</button>`
              : '<span class="c-chip c-chip--teal">выполняется</span>';
          return `<div class="card c-panel"><b>${COMMAND_KIND_NAMES[c.kind]}</b> ${c.color ? COLOR_NAMES[c.color] : ''} ${c.oreLevel ? levelBadge(c.oreLevel) : ''}
            <div class="dim">${c.progress}/${c.target} · награда ${c.rewardContribution} вклада, ${c.rewardEnergy} энергии</div>
            ${action}</div>`;
        })
        .join('') || '<div class="dim">Приказов нет</div>'}`;
  }

  if (tab === 'profile') {
    const ranking = extra.ranking ?? [];
    const settings = getSettings();
    return `
      <h2>${escapeHtml(player.name)}</h2>
      <div class="card c-panel faction-hero" data-faction="${player.faction}">
        ${factionMark(player.faction, 42)}
        <div class="faction-hero-body">
          <span class="faction-hero-label">Фракция</span>
          <b>${factionName(player)}</b>
          <span class="faction-epithet">${FACTION_EPITHETS[player.faction]}</span>
          <div class="dim">Вклад: ${player.contribution} · Отправлено руды: ${player.deposited}</div>
        </div>
      </div>
      <h3>Микросезон</h3>
      <div class="card c-panel">${renderWeekSummary(player, extra.microSeason ?? null, serverNow())}</div>
      <h3>Фракции</h3>
      ${extra.factions
        ? extra.factions
            .map((f) => {
              const rank = ranking.find((r) => r.faction === f.id);
              return `<div class="card c-panel faction-row${f.id === player.faction ? ' mine' : ''}" data-faction="${f.id}">
                <div class="faction-row-head">${factionMark(f.id, 20)}<b>${FACTION_NAMES[f.id]}</b>${rank ? ` · ${rank.place} место` : ''}</div>
                <div class="dim">Сезонный зачёт: ${f.seasonScore} · котёл: ${f.pot} · буров ${MAX_DRILL_LEVEL} ур.: ${f.drill5Count}/${SEASON_DRILL5_TARGET}</div></div>`;
            })
            .join('')
        : '<div class="dim">Нет данных</div>'}
      <h3>Оружие</h3>
      ${factionWeapons(player)
        .map(
          (w) => `<div class="card c-panel faction-weapon" data-faction="${player.faction}"><b>${icon('weapon-' + w.id, 20)}${w.name}</b> · ${w.cost} очков
            ${player.weapons.includes(w.id) ? '<span class="c-chip c-chip--teal">куплено</span>' : `<button class="c-btn c-btn--primary" data-buy="${w.id}" ${player.contribution >= w.cost ? '' : 'disabled'}>Купить</button>
            ${player.contribution < w.cost ? `<div class="dim why">Не хватает: ${missing(player.contribution, w.cost)} очков вклада</div>` : ''}`}</div>`
        )
        .join('')}
      <h3>Настройки</h3>
      <div class="card c-panel settings">
        <label class="setting"><input type="checkbox" data-setting="sound" ${settings.sound ? 'checked' : ''}/> Звук</label>
        <label class="setting">Громкость
          <input type="range" min="0" max="100" step="5" value="${Math.round(settings.volume * 100)}" data-setting="volume" />
        </label>
        <label class="setting"><input type="checkbox" data-setting="haptics" ${settings.haptics ? 'checked' : ''}/> Вибрация</label>
        <label class="setting"><input type="checkbox" data-setting="shake" ${settings.shake ? 'checked' : ''}/> Тряска экрана</label>
      </div>
      <button class="c-btn c-btn--gold" data-action="desant">Высадка</button>`;
  }

  if (tab === 'desant') {
    if (extra.seasonState === 'pending') {
      return `
      <button class="c-btn c-btn--dark" data-action="back">← Назад в профиль</button>
      <h2>Высадка</h2>
      <div class="card c-panel">Сезон начнётся с первой чип-войны.<br/>До неё места фракций не определяются, жетон десанта не выдаётся.</div>
      <div class="card c-panel">Ближайшая ЧВ через <b>${formatTime((extra.nextChipWarAt ?? 0) - serverNow())}</b></div>`;
    }
    return `
      <button class="c-btn c-btn--dark" data-action="back">← Назад в профиль</button>
      <h2>Высадка</h2>
      <div class="card c-panel">Место фракции: <b>${extra.place ?? '—'}</b><br/>Множитель стартовых ресурсов: <b>×${extra.multiplier ?? 1}</b><br/>${extra.final ? 'Сезон завершён — жетон финальный' : 'Сезон идёт — жетон обновится после следующей ЧВ'}</div>
      <div class="card c-panel"><div class="dim">Отставание от следующего места</div><b>${extra.gapText ?? '—'}</b></div>
      <div class="card c-panel"><div class="dim">Прогресс сезона: игроки с буром ${MAX_DRILL_LEVEL}</div>
        ${(extra.factions ?? [])
          .map(
            (f) =>
              `<div class="quota-row" data-faction="${f.id}"><span>${factionMark(f.id, 14)}${FACTION_NAMES[f.id]}</span><i class="bar"><i style="width:${Math.min(100, (f.drill5Count / SEASON_DRILL5_TARGET) * 100)}%"></i></i><b>${f.drill5Count}/${SEASON_DRILL5_TARGET}</b></div>`
          )
          .join('')}
      </div>
      <div class="card c-panel"><div class="dim">Жетон десанта</div><textarea readonly id="desant-token">${escapeHtml(extra.token ?? '')}</textarea></div>
      ${
        extra.secondGameUrl
          ? `<a class="button c-btn c-btn--gold" href="${escapeHtml(extra.secondGameUrl)}">Перейти во вторую игру</a>`
          : `<div class="dim">Вторая игра ещё не открыта</div>
             <div class="card c-panel">Ближайшая ЧВ через <b>${formatTime((extra.nextChipWarAt ?? 0) - serverNow())}</b></div>`
      }`;
  }

  return '';
}

export async function renderScreen(tab: TabId, root: HTMLElement): Promise<void> {
  const player = store.player;
  if (!player || tab === 'mine') return;
  const seq = ++renderSeq;
  // Сменили вкладку — прошлый экран убираем сразу: иначе, пока летит ответ, под новой
  // вкладкой висит чужой контент. Перерисовка того же экрана контент не трогает.
  if (root.dataset.tab !== tab) {
    root.dataset.tab = tab;
    root.innerHTML = '<div class="dim">Загрузка…</div>';
  }
  const extra: ScreenData = {};
  if (tab === 'profile' || tab === 'desant') {
    const faction = await request<{ factions: FactionRow[]; ranking: RankRow[] }>('GET', '/api/faction');
    extra.factions = faction.factions;
    extra.ranking = faction.ranking;
  }
  if (tab === 'profile') {
    const season = await request<{ microSeason?: MicroSeasonView }>('GET', '/api/season');
    extra.microSeason = season.microSeason;
  }
  if (tab === 'base') {
    const season = await request<{ depositOpen: boolean }>('GET', '/api/season');
    extra.depositOpen = season.depositOpen;
    extra.baseTab = baseTab;
    extra.baseBuilding = baseBuilding;
  }
  if (tab === 'comm') {
    // Приказы выдаёт сервер при каждом обращении: экран забирает их вместе со свежим состоянием.
    await store.fetchState<{ player: PlayerState; commands: unknown[]; slots: number }>('/api/commands');
  }
  if (tab === 'desant') {
    const season = await request<{ season: { state: string }; nextChipWarAt: number }>('GET', '/api/season');
    extra.seasonState = season.season.state;
    extra.nextChipWarAt = season.nextChipWarAt;
    // До первой ЧВ мест нет и жетон не выдаётся (сервер отвечает 409).
    if (season.season.state !== 'pending') {
      const desant = await request<{ token: string; place: number; multiplier: number; final: boolean; secondGameUrl: string }>('GET', '/api/desant');
      extra.token = desant.token;
      extra.place = desant.place;
      extra.multiplier = desant.multiplier;
      extra.final = desant.final;
      extra.secondGameUrl = desant.secondGameUrl;
      const ranking = extra.ranking ?? [];
      const mine = ranking.find((r) => r.faction === player.faction);
      const above = mine ? ranking.find((r) => r.place === mine.place - 1) : undefined;
      extra.gapText = !mine || !above
        ? 'Фракция лидирует'
        : above.score > mine.score
          ? `${above.score - mine.score} руды до ${above.place} места`
          : `Равный зачёт — место решают буры ${MAX_DRILL_LEVEL} и время`;
    }
  }
  // Пока летел ответ, экран могли переключить или обновить ещё раз: устаревший ответ не рисуем.
  if (seq !== renderSeq) return;
  // Признак открытого экрана для проверок в браузере.
  root.dataset.tab = tab;
  // Ответ /api/commands мог обновить состояние: рисуем самое свежее.
  // Канвас сцены базы переживает перерисовку: иначе каждый опрос состояния обрывал бы
  // анимацию сцены и начинал её заново.
  const previousCanvas = root.querySelector<HTMLCanvasElement>('#base-canvas');
  // Фоновая перерисовка не должна сбрасывать прокрутку открытого экрана. Позицию
  // берём прямо перед заменой разметки: за время запроса игрок мог прокрутить
  // панель, и старая позиция вернула бы экран назад.
  const scrollTop = root.scrollTop;
  root.innerHTML = html(store.player ?? player, tab, extra);
  if (previousCanvas) {
    const fresh = root.querySelector<HTMLCanvasElement>('#base-canvas');
    if (fresh) fresh.replaceWith(previousCanvas);
  }
  root.scrollTop = scrollTop;
  bind(root, tab);
}

function bind(root: HTMLElement, tab: TabId): void {
  const player = store.player!;
  const rerender = () => renderScreen(tab, root).catch((error: unknown) => showToast(errorText(error)));
  const act = (path: string, body: unknown, done?: (data: any) => void) =>
    void store
      .run(path, body)
      .then((data) => {
        done?.(data);
        return rerender();
      })
      .catch((error: unknown) => {
        showToast(errorText(error));
        // Вернуть экран к состоянию сервера: например, тумблер авто-тапа после отказа.
        return rerender();
      });

  root.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach((b) =>
    b.addEventListener('click', () => act('/api/upgrade', { structure: b.dataset.upgrade }))
  );
  root.querySelectorAll<HTMLButtonElement>('[data-branch-upgrade]').forEach((b) =>
    b.addEventListener('click', () => act('/api/processor/upgrade', { branch: b.dataset.branchUpgrade }))
  );
  root.querySelectorAll<HTMLButtonElement>('[data-daily-claim]').forEach((b) =>
    b.addEventListener('click', () => act('/api/daily/claim', { kind: b.dataset.dailyClaim }))
  );
  root.querySelector('[data-action="auto-mode"]')?.addEventListener('click', () => act('/api/processor/auto', { mode: 'auto' }));
  root.querySelector('[data-action="auto-process"]')?.addEventListener('click', () => {
    const level = Number(root.querySelector<HTMLSelectElement>('#auto-level')?.value ?? 1);
    const color = root.querySelector<HTMLSelectElement>('#auto-color')?.value;
    act('/api/processor/auto', { level, color });
  });
  root.querySelector('[data-action="smelt"]')?.addEventListener('click', () => {
    const level = Number(root.querySelector<HTMLSelectElement>('#smelt-level')?.value ?? 1);
    const color = root.querySelector<HTMLSelectElement>('#smelt-color')?.value;
    act('/api/smelt', { level, color, times: 1 });
  });
  root.querySelector('[data-action="upgrade-radar"]')?.addEventListener('click', () => act('/api/radar/upgrade', {}));
  root.querySelectorAll<HTMLButtonElement>('[data-base-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      baseTab = b.dataset.baseTab === 'automation' ? 'automation' : b.dataset.baseTab === 'map' ? 'map' : 'scene';
      baseBuilding = null;
      void rerender();
    })
  );
  // Шторка сцены: тап по зданию открывает его карточку, «Закрыть» убирает выбор.
  root.querySelector('[data-action="close-base-sheet"]')?.addEventListener('click', () => {
    baseBuilding = null;
    void rerender();
  });
  // Сцена базы: цикл кадров живёт между перерисовками панели, сам канвас сохраняется.
  const canvas = root.querySelector<HTMLCanvasElement>('#base-canvas');
  if (canvas) {
    if (!sceneView || sceneCanvas !== canvas) {
      sceneView?.destroy();
      sceneCanvas = canvas;
      sceneView = new BaseSceneView(canvas, (building) => {
        baseBuilding = building;
        void rerender();
      });
    }
    sceneView.setPlayer(player);
    sceneView.setSelected(baseBuilding);
    sceneView.start();
  } else {
    sceneView?.stop();
  }
  const levelSelect = root.querySelector<HTMLSelectElement>('#process-level');
  const colorSelect = root.querySelector<HTMLSelectElement>('#process-color');
  const processButton = root.querySelector<HTMLButtonElement>('[data-action="process"]');
  // Кнопка активна только когда выбранной руды хватает на партию: пересчёт на смену селекта.
  const syncProcess = () => {
    processLevel = Number(levelSelect?.value ?? processLevel) as OreLevel;
    processColor = (colorSelect?.value ?? processColor) as OreColor;
    if (processButton) processButton.disabled = !canProcessOre(store.player!, processLevel, processColor);
    const reason = root.querySelector<HTMLElement>('#process-reason');
    if (reason) reason.textContent = processWhy(store.player!);
  };
  levelSelect?.addEventListener('change', syncProcess);
  colorSelect?.addEventListener('change', syncProcess);
  const smeltLevelSelect = root.querySelector<HTMLSelectElement>('#smelt-level');
  const smeltColorSelect = root.querySelector<HTMLSelectElement>('#smelt-color');
  const smeltButton = root.querySelector<HTMLButtonElement>('[data-action="smelt"]');
  // Переплавка: кнопка и причина обновляются на смену выбранной руды.
  const syncSmelt = () => {
    smeltLevel = Number(smeltLevelSelect?.value ?? smeltLevel) as OreLevel;
    smeltColor = (smeltColorSelect?.value ?? smeltColor) as OreColor;
    if (smeltButton) smeltButton.disabled = !canSmelt(store.player!, smeltLevel, smeltColor);
    const reason = root.querySelector<HTMLElement>('#smelt-reason');
    if (reason) reason.textContent = smeltWhy(store.player!, smeltLevel, smeltColor);
  };
  smeltLevelSelect?.addEventListener('change', syncSmelt);
  smeltColorSelect?.addEventListener('change', syncSmelt);
  processButton?.addEventListener('click', () =>
    act('/api/process', { level: processLevel, color: processColor }, (data: { enhancer: Enhancer | null }) =>
      showToast(
        data.enhancer
          ? `Получен усилитель: ${ENHANCER_NAMES[data.enhancer.type]} ${data.enhancer.level} ур.`
          : 'Переработка не дала усилителя',
        data.enhancer ? 'ok' : 'info'
      )
    )
  );
  root.querySelector('[data-action="send"]')?.addEventListener('click', () =>
    act('/api/teleport/send', { amount: 1_000_000 }, (data: { sent: number }) => showToast(`Отправлено руды: ${data.sent}`, 'ok'))
  );
  root.querySelector<HTMLInputElement>('[data-action="autotap"]')?.addEventListener('change', (event) =>
    act('/api/autotap', { on: (event.target as HTMLInputElement).checked })
  );
  root.querySelector<HTMLInputElement>('[data-action="autoscan"]')?.addEventListener('change', (event) =>
    act('/api/autoscan', { on: (event.target as HTMLInputElement).checked })
  );
  root.querySelectorAll<HTMLButtonElement>('[data-equip]').forEach((b) =>
    b.addEventListener('click', () => {
      const slot = firstFreeSlot(player);
      if (slot !== null) act('/api/equip', { id: b.dataset.equip, slot });
    })
  );
  root.querySelectorAll<HTMLButtonElement>('[data-unequip]').forEach((b) =>
    b.addEventListener('click', () => act('/api/unequip', { id: b.dataset.unequip }))
  );
  root.querySelectorAll<HTMLButtonElement>('[data-merge]').forEach((b) =>
    b.addEventListener('click', () => {
      const source = player.enhancers.find((e) => e.id === b.dataset.merge);
      const partner = player.enhancers.find((e) => e.id !== source?.id && e.slot === null && e.type === source?.type && e.level === source?.level);
      if (source && partner) act('/api/merge', { a: source.id, b: partner.id });
    })
  );
  root.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((b) =>
    b.addEventListener('click', () => act('/api/commands/accept', { id: b.dataset.accept }))
  );
  root.querySelectorAll<HTMLButtonElement>('[data-claim]').forEach((b) =>
    b.addEventListener('click', () => act('/api/commands/claim', { id: b.dataset.claim }))
  );
  root.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) =>
    b.addEventListener('click', () => act('/api/buy-weapon', { weaponId: b.dataset.buy }))
  );
  root.querySelector('[data-action="desant"]')?.addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('novus:open', { detail: 'desant' }));
  });
  root.querySelector('[data-action="back"]')?.addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('novus:open', { detail: 'profile' }));
  });
  // Настройки применяются сразу и пишутся в localStorage: сеть для этого не нужна.
  root.querySelectorAll<HTMLInputElement>('[data-setting]').forEach((input) => {
    const apply = () => {
      const key = input.dataset.setting as keyof Settings;
      const value = input.type === 'checkbox' ? input.checked : Number(input.value) / 100;
      updateSettings({ [key]: value } as Partial<Settings>);
      // Переключил звук — сразу слышит, что получилось.
      if (key === 'sound' || key === 'volume') play('tap');
    };
    input.addEventListener(input.type === 'range' ? 'input' : 'change', apply);
  });
}
