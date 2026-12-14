import {
  ALL_COLORS,
  COMMAND_ENERGY_COST,
  COMM_SLOTS,
  DEPOSIT_WINDOW_MS,
  FACTION_NAMES,
  MAX_DRILL_LEVEL,
  MAX_ENHANCER_LEVEL,
  ORE_LEVELS,
  PROCESS_BATCH,
  REACTOR_CAPACITY,
  REACTOR_GEN,
  SEASON_DRILL5_TARGET,
  STORAGE_CAPACITY,
  TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND,
  energyCapacity,
  oreKey,
  slotCount,
  storageUsed,
  upgradeCost,
  type Enhancer,
  type FactionId,
  type OreColor,
  type OreLevel,
  type PlayerState,
  type StructureId
} from '@novus/shared';
import { request } from '../api';
import { icon } from '../assets';
import { store } from '../store';
import { COLOR_NAMES, errorText, escapeHtml, formatNumber, formatTime, levelBadge } from './format';
import { COMMAND_KIND_NAMES, ENHANCER_NAMES, factionName, factionWeapons, structureList, type TabId } from './tabs';
import { showToast } from './toast';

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
  seasonState?: string;
  nextChipWarAt?: number;
  token?: string;
  place?: number;
  multiplier?: number;
  final?: boolean;
  secondGameUrl?: string;
  gapText?: string;
}

/** Номер последнего рендера: устаревший ответ не должен перерисовывать экран. */
let renderSeq = 0;

const DEPOSIT_HOURS = Math.round(DEPOSIT_WINDOW_MS / 3_600_000);

function structureEffect(id: StructureId, level: number): string {
  if (id === 'storage') return `вместимость ${STORAGE_CAPACITY[level]}`;
  if (id === 'reactor') return `${REACTOR_GEN[level]}/с, ёмкость ${REACTOR_CAPACITY[level]}`;
  if (id === 'comm') return `слотов ${COMM_SLOTS[level]}`;
  return `${TELEPORT_MAX_SEND[level]} за передачу, ${TELEPORT_ENERGY_PER_UNIT[level]} энергии за единицу`;
}

/** Выбор в селектах «Переработки»: переживает перерисовки экрана «База». */
let processLevel: OreLevel = 1;
let processColor: OreColor = 'red';

/** Хватает ли выбранной руды на партию: только для показа кнопки, списание считает сервер. */
function canProcessOre(player: PlayerState, level: OreLevel, color: OreColor): boolean {
  return (player.stock[oreKey(level, color)] ?? 0) >= PROCESS_BATCH;
}

/** Хватает ли руды на улучшение: только для показа кнопки, прогресс считает сервер. */
function canUpgrade(player: PlayerState, id: StructureId): boolean {
  const cost = upgradeCost(player, id);
  return cost !== null && (player.stock[oreKey(cost.level, cost.color)] ?? 0) >= cost.amount;
}

function firstFreeSlot(player: PlayerState): number | null {
  for (let slot = 0; slot < slotCount(player); slot++) {
    if (!player.enhancers.some((e) => e.slot === slot)) return slot;
  }
  return null;
}

export function html(player: PlayerState, tab: TabId, extra: ScreenData): string {
  if (tab === 'base') {
    const maxSend = TELEPORT_MAX_SEND[player.structures.teleport];
    const canSend = extra.depositOpen === true && storageUsed(player) > 0;
    return `
      <h2>База</h2>
      ${structureList(player)
        .map((s) => {
          const cost = upgradeCost(player, s.id);
          const costText = cost ? `${cost.amount} ${COLOR_NAMES[cost.color]} +${cost.level}` : 'максимум';
          return `<div class="card"><b>${icon('structure-' + s.id, 20)}${s.name}</b> · ур. ${s.level}
            <div class="dim">${s.hint}: ${structureEffect(s.id, s.level)}</div>
            <button data-upgrade="${s.id}" ${canUpgrade(player, s.id) ? '' : 'disabled'}>Улучшить: ${costText}</button></div>`;
        })
        .join('')}
      <h3>Переработка</h3>
      <div class="card">
        <select id="process-level">${ORE_LEVELS.map((l) => `<option value="${l}"${l === processLevel ? ' selected' : ''}>+${l}</option>`).join('')}</select>
        <select id="process-color">${ALL_COLORS.map((c) => `<option value="${c}"${c === processColor ? ' selected' : ''}>${COLOR_NAMES[c]}</option>`).join('')}</select>
        <button data-action="process" ${canProcessOre(player, processLevel, processColor) ? '' : 'disabled'}>Переработать ${PROCESS_BATCH}</button>
        <div class="dim">Усилителей: ${player.enhancers.length}</div>
      </div>
      <h3>Телепорт</h3>
      <div class="card">
        <button data-action="send" ${canSend ? '' : 'disabled'}>Отправить до ${maxSend} руды в котёл</button>
        <div class="dim">${extra.depositOpen ? 'Окно сдачи открыто' : `Окно сдачи закрыто — откроется за ${DEPOSIT_HOURS} ч. до ЧВ`}</div>
      </div>`;
  }

  if (tab === 'drill') {
    const freeSlot = firstFreeSlot(player);
    return `
      <h2>${icon('drill-' + Math.max(1, player.drill), 20)}Бур ${player.drill}</h2>
      <div class="card"><label><input type="checkbox" data-action="autotap" ${player.autoTap ? 'checked' : ''}/> Авто-тап</label></div>
      <h3>Слоты (${slotCount(player)})</h3>
      ${Array.from({ length: slotCount(player) }, (_, slot) => {
        const equipped = player.enhancers.find((e) => e.slot === slot);
        return `<div class="card${equipped ? ` item lvl-${equipped.level}` : ''}">Слот ${slot + 1}: ${equipped ? `${icon('enhancer-' + equipped.type)}${ENHANCER_NAMES[equipped.type]} ${levelBadge(equipped.level)} <button data-unequip="${equipped.id}">Снять</button>` : 'пусто'}</div>`;
      }).join('')}
      <h3>Усилители</h3>
      ${player.enhancers
        .filter((e) => e.slot === null)
        .map((e) => {
          const partner = player.enhancers.some((o) => o.id !== e.id && o.slot === null && o.type === e.type && o.level === e.level);
          const canMerge = partner && e.level < MAX_ENHANCER_LEVEL;
          return `<div class="card item lvl-${e.level}">${icon('enhancer-' + e.type)}${ENHANCER_NAMES[e.type]} ${levelBadge(e.level)}
          <button data-equip="${e.id}" ${freeSlot === null ? 'disabled' : ''}>Надеть</button>
          <button data-merge="${e.id}" ${canMerge ? '' : 'disabled'}>Слить</button></div>`;
        })
        .join('') || '<div class="dim">Нет свободных усилителей</div>'}`;
  }

  if (tab === 'comm') {
    return `
      <h2>Связь</h2>
      <div class="dim">Слотов: ${player.commands.length}/${COMM_SLOTS[player.structures.comm]} · энергия ${formatNumber(player.energy)}/${formatNumber(energyCapacity(player))}</div>
      ${player.commands
        .map((c) => {
          const action = !c.accepted
            ? `<button data-accept="${c.id}">Принять (${COMMAND_ENERGY_COST} энергии)</button>`
            : c.progress >= c.target
              ? `<button data-claim="${c.id}">Забрать</button>`
              : '<span class="dim">выполняется</span>';
          return `<div class="card"><b>${COMMAND_KIND_NAMES[c.kind]}</b> ${c.color ? COLOR_NAMES[c.color] : ''} ${c.oreLevel ? levelBadge(c.oreLevel) : ''}
            <div class="dim">${c.progress}/${c.target} · награда ${c.rewardContribution} вклада, ${c.rewardEnergy} энергии</div>
            ${action}</div>`;
        })
        .join('') || '<div class="dim">Приказов нет</div>'}`;
  }

  if (tab === 'profile') {
    const ranking = extra.ranking ?? [];
    return `
      <h2>${escapeHtml(player.name)}</h2>
      <div class="card">Фракция: ${factionName(player)}<br/>Вклад: ${player.contribution}<br/>Отправлено руды: ${player.deposited}</div>
      <h3>Фракции</h3>
      ${extra.factions
        ? extra.factions
            .map((f) => {
              const rank = ranking.find((r) => r.faction === f.id);
              return `<div class="card${f.id === player.faction ? ' mine' : ''}"><b>${FACTION_NAMES[f.id]}</b>${rank ? ` · ${rank.place} место` : ''}
                <div class="dim">Сезонный зачёт: ${f.seasonScore} · котёл: ${f.pot} · буров ${MAX_DRILL_LEVEL} ур.: ${f.drill5Count}/${SEASON_DRILL5_TARGET}</div></div>`;
            })
            .join('')
        : '<div class="dim">Нет данных</div>'}
      <h3>Оружие</h3>
      ${factionWeapons(player)
        .map(
          (w) => `<div class="card"><b>${icon('weapon-' + w.id, 20)}${w.name}</b> · ${w.cost} очков
            ${player.weapons.includes(w.id) ? '<span class="dim">куплено</span>' : `<button data-buy="${w.id}" ${player.contribution >= w.cost ? '' : 'disabled'}>Купить</button>`}</div>`
        )
        .join('')}
      <button data-action="desant">Высадка</button>`;
  }

  if (tab === 'desant') {
    if (extra.seasonState === 'pending') {
      return `
      <h2>Высадка</h2>
      <div class="card">Сезон начнётся с первой чип-войны.<br/>До неё места фракций не определяются, жетон десанта не выдаётся.</div>
      <div class="card">Ближайшая ЧВ через <b>${formatTime((extra.nextChipWarAt ?? 0) - Date.now())}</b></div>`;
    }
    return `
      <h2>Высадка</h2>
      <div class="card">Место фракции: <b>${extra.place ?? '—'}</b><br/>Множитель стартовых ресурсов: <b>×${extra.multiplier ?? 1}</b><br/>${extra.final ? 'Сезон завершён — жетон финальный' : 'Сезон идёт — жетон обновится после следующей ЧВ'}</div>
      <div class="card"><div class="dim">Отставание от следующего места</div><b>${extra.gapText ?? '—'}</b></div>
      <div class="card"><div class="dim">Прогресс сезона: игроки с буром ${MAX_DRILL_LEVEL}</div>
        ${(extra.factions ?? [])
          .map(
            (f) =>
              `<div class="quota-row"><span>${FACTION_NAMES[f.id]}</span><i class="bar"><i style="width:${Math.min(100, (f.drill5Count / SEASON_DRILL5_TARGET) * 100)}%"></i></i><b>${f.drill5Count}/${SEASON_DRILL5_TARGET}</b></div>`
          )
          .join('')}
      </div>
      <div class="card"><div class="dim">Жетон десанта</div><textarea readonly id="desant-token">${escapeHtml(extra.token ?? '')}</textarea></div>
      ${
        extra.secondGameUrl
          ? `<a class="button" href="${escapeHtml(extra.secondGameUrl)}">Перейти во вторую игру</a>`
          : `<div class="dim">Вторая игра ещё не открыта</div>
             <div class="card">Ближайшая ЧВ через <b>${formatTime((extra.nextChipWarAt ?? 0) - Date.now())}</b></div>`
      }`;
  }

  return '';
}

export async function renderScreen(tab: TabId, root: HTMLElement): Promise<void> {
  const player = store.player;
  if (!player || tab === 'mine') return;
  const seq = ++renderSeq;
  const extra: ScreenData = {};
  if (tab === 'profile' || tab === 'desant') {
    const faction = await request<{ factions: FactionRow[]; ranking: RankRow[] }>('GET', '/api/faction');
    extra.factions = faction.factions;
    extra.ranking = faction.ranking;
  }
  if (tab === 'base') {
    const season = await request<{ depositOpen: boolean }>('GET', '/api/season');
    extra.depositOpen = season.depositOpen;
  }
  if (tab === 'comm') {
    // Приказы выдаёт сервер при каждом обращении: экран забирает их вместе со свежим состоянием.
    const data = await request<{ player: PlayerState; commands: unknown[]; slots: number }>('GET', '/api/commands');
    store.setPlayer(data.player);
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
  root.innerHTML = html(store.player ?? player, tab, extra);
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
  const levelSelect = root.querySelector<HTMLSelectElement>('#process-level');
  const colorSelect = root.querySelector<HTMLSelectElement>('#process-color');
  const processButton = root.querySelector<HTMLButtonElement>('[data-action="process"]');
  // Кнопка активна только когда выбранной руды хватает на партию: пересчёт на смену селекта.
  const syncProcess = () => {
    processLevel = Number(levelSelect?.value ?? processLevel) as OreLevel;
    processColor = (colorSelect?.value ?? processColor) as OreColor;
    if (processButton) processButton.disabled = !canProcessOre(store.player!, processLevel, processColor);
  };
  levelSelect?.addEventListener('change', syncProcess);
  colorSelect?.addEventListener('change', syncProcess);
  processButton?.addEventListener('click', () =>
    act('/api/process', { level: processLevel, color: processColor }, (data: { enhancer: Enhancer | null }) =>
      showToast(
        data.enhancer
          ? `Получен усилитель: ${ENHANCER_NAMES[data.enhancer.type]} ${data.enhancer.level} ур.`
          : 'Переработка не дала усилителя'
      )
    )
  );
  root.querySelector('[data-action="send"]')?.addEventListener('click', () =>
    act('/api/teleport/send', { amount: 1_000_000 }, (data: { sent: number }) => showToast(`Отправлено руды: ${data.sent}`))
  );
  root.querySelector<HTMLInputElement>('[data-action="autotap"]')?.addEventListener('change', (event) =>
    act('/api/autotap', { on: (event.target as HTMLInputElement).checked })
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
}
