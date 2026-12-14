import { FACTION_NAMES, STRUCTURES, WEAPONS, type CommandKind, type EnhancerType, type PlayerState } from '@novus/shared';

export const TABS = [
  { id: 'mine', label: 'Шахта' },
  { id: 'base', label: 'База' },
  { id: 'drill', label: 'Бур' },
  { id: 'comm', label: 'Связь' },
  { id: 'profile', label: 'Профиль' }
] as const;

export type TabId = (typeof TABS)[number]['id'] | 'desant';

export const STRUCTURE_NAMES = { storage: 'Хранилище', reactor: 'Энергоустановка', comm: 'Станция связи', teleport: 'Телепорт' } as const;
export const STRUCTURE_HINT = {
  storage: 'Вместимость руды',
  reactor: 'Выработка и ёмкость энергии',
  comm: 'Слоты и частота приказов',
  teleport: 'Объём передачи и цена энергии'
} as const;

export const ENHANCER_NAMES: Record<EnhancerType, string> = { might: 'Мощь', precision: 'Точность', flow: 'Поток', resonance: 'Резонанс' };
export const COMMAND_KIND_NAMES: Record<CommandKind, string> = { mine: 'Добыть', mineRare: 'Добыть редкую', process: 'Переработать', deposit: 'Сдать в котёл' };

export function factionName(player: PlayerState): string {
  return FACTION_NAMES[player.faction];
}

export function factionWeapons(player: PlayerState) {
  return WEAPONS.filter((w) => w.faction === player.faction);
}

export function structureList(player: PlayerState) {
  return STRUCTURES.map((id) => ({ id, name: STRUCTURE_NAMES[id], hint: STRUCTURE_HINT[id], level: player.structures[id] }));
}
