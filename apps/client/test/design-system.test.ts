import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CSS_VARIABLES,
  FACTION_CSS_VARIABLES,
  FACTION_HEX,
  LEVEL_CSS_VARIABLES,
  LEVEL_HEX,
  ORE_CSS_VARIABLES,
  ORE_HEX,
  TERMINAL_CSS_VARIABLES,
  TERMINAL_HEX,
  UI_COLORS,
  createPlayerState,
  type OreLevel,
  type PlayerState
} from '@novus/shared';
import { html } from '../src/ui/screens';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
const css = read('../src/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');

/** Обходит apps/client/src и возвращает весь код плюс index.html: по нему ищем потребителей классов. */
function sources(): string[] {
  const files: string[] = [];
  const walk = (dir: URL) => {
    for (const entry of readdirSync(fileURLToPath(dir), { withFileTypes: true })) {
      const next = new URL(`${entry.name}`, dir.href);
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir.href));
      else if (/\.(ts|html)$/.test(entry.name)) files.push(read(next.href));
    }
  };
  walk(new URL('../src/', import.meta.url));
  files.push(read('../index.html'));
  return files;
}

/** Классы, которые CSS не стилюет, а только размечают: их проверяет направление «разметка → стиль». */
const MARKUP_HOOKS = ['stock', 'settings'];

/**
 * Классы из разметки: точные имена и динамические семейства. `lvl-${level}` даёт префикс
 * `lvl-`, и под него подпадают все правила `.lvl-N` — иначе проверка зависела бы от того,
 * какие уровни попали в фикстуру.
 */
function classTokens(markup: string): { exact: string[]; dynamic: string[] } {
  const tokens: string[] = [];
  for (const match of markup.matchAll(/class="([^"]*)"/g)) tokens.push(...match[1].split(/\s+/));
  for (const match of markup.matchAll(/class="([^"]*?)\$\{/g)) tokens.push(...match[1].split(/\s+/));
  for (const match of markup.matchAll(/className\s*=\s*'([^']+)'/g)) tokens.push(match[1]);
  for (const match of markup.matchAll(/classList\.(?:add|toggle|remove)\('([^']+)'/g)) tokens.push(match[1]);
  const all = tokens.filter((name) => /^[a-z][a-z0-9_-]*$/.test(name));
  return {
    exact: [...new Set(all.filter((name) => !name.endsWith('-')))],
    dynamic: [...new Set(all.filter((name) => name.endsWith('-')))]
  };
}

const cssClasses = new Set([...css.replace(/\{[^{}]*\}/g, '').matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]));

const rootVars = new Map<string, string>();
for (const block of css.matchAll(/:root\s*\{([\s\S]*?)\}/g)) {
  for (const decl of block[1].matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?)/g)) rootVars.set(decl[1], decl[2].toLowerCase());
}

function fixture(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', 0), ...overrides };
}

describe('палитра', () => {
  it('каждый токен UI_COLORS объявлен в CSS под своим именем', () => {
    for (const [name, hex] of Object.entries(UI_COLORS)) {
      expect(rootVars.get(CSS_VARIABLES[name as keyof typeof UI_COLORS]), `цвет ${name}`).toBe(hex.toLowerCase());
    }
  });

  it('цвета руды и уровней в CSS равны значениям из shared', () => {
    for (const [color, hex] of Object.entries(ORE_HEX)) {
      expect(rootVars.get(ORE_CSS_VARIABLES[color as keyof typeof ORE_HEX]), `руда ${color}`).toBe(hex.toLowerCase());
    }
    for (const [level, hex] of Object.entries(LEVEL_HEX)) {
      expect(rootVars.get(LEVEL_CSS_VARIABLES[level as OreLevel]), `уровень ${level}`).toBe(hex.toLowerCase());
    }
  });

  it('каждый терминальный токен объявлен в CSS под своим именем', () => {
    for (const [name, hex] of Object.entries(TERMINAL_HEX)) {
      expect(rootVars.get(TERMINAL_CSS_VARIABLES[name as keyof typeof TERMINAL_HEX]), `токен ${name}`).toBe(hex.toLowerCase());
    }
  });

  it('каждый фракционный токен объявлен в CSS под своим именем', () => {
    for (const [name, hex] of Object.entries(FACTION_HEX)) {
      expect(rootVars.get(FACTION_CSS_VARIABLES[name as keyof typeof FACTION_HEX]), `фракция ${name}`).toBe(hex.toLowerCase());
    }
  });

  it('в :root нет цветов, которых нет в палитре', () => {
    const tracked = new Set([
      ...Object.values(CSS_VARIABLES),
      ...Object.values(ORE_CSS_VARIABLES),
      ...Object.values(LEVEL_CSS_VARIABLES),
      ...Object.values(TERMINAL_CSS_VARIABLES),
      ...Object.values(FACTION_CSS_VARIABLES)
    ]);
    expect([...rootVars.keys()].filter((name) => !tracked.has(name))).toEqual([]);
  });

  it('вне :root цвета не прописаны литералом', () => {
    const stray = [...css.replace(/:root\s*\{[\s\S]*?\}/g, '').matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]);
    expect(stray).toEqual([]);
  });
});

describe('классы', () => {
  let rendered = '';

  beforeAll(async () => {
    // Модули HUD трогают window/document при импорте: заглушки ставим до загрузки.
    vi.stubGlobal('window', { innerHeight: 640, addEventListener: () => {}, clearTimeout: () => {}, setTimeout: () => 0 });
    vi.stubGlobal('document', { dispatchEvent: () => {}, addEventListener: () => {} });
    vi.resetModules();
    const root: Record<string, unknown> = { dataset: {}, innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
    const { store } = await import('../src/store');
    const { renderHud } = await import('../src/ui/hud');
    const flow = { id: 'e1', type: 'flow' as const, level: 1, slot: 0 };
    for (const player of [
      fixture(),
      fixture({ pendingDrill: 2, enhancers: [flow], stock: { '1:red': 500 } }),
      fixture({ drill: 1, enhancers: [{ id: 'e2', type: 'might', level: 3, slot: null }, flow] })
    ]) {
      store.setPlayer(player);
      renderHud(root as unknown as HTMLElement);
      rendered += root.innerHTML as string;
    }
    rendered +=
      html(fixture({ stock: { '1:red': 10, '2:blue': 40 } }), 'base', { depositOpen: true }) +
      html(fixture({ drill: 1, enhancers: [flow] }), 'drill', {}) +
      html(fixture({ commands: [{ id: 'c1', kind: 'mine', color: 'red', oreLevel: 1, target: 5, progress: 2, rewardContribution: 1, rewardEnergy: 50, expiresAt: Date.now(), accepted: false }] }), 'comm', {}) +
      html(fixture(), 'profile', { factions: [{ id: 'crystal', pot: 1, seasonScore: 0, drill5Count: 0 }], ranking: [] }) +
      html(fixture(), 'desant', { seasonState: 'pending', nextChipWarAt: Date.now() }) +
      html(fixture(), 'desant', { seasonState: 'active', token: 'T', secondGameUrl: 'https://x.example/' });
    rendered += sources().join('\n');
  });

  it('у каждого класса из разметки есть правило в CSS', () => {
    const { exact, dynamic } = classTokens(rendered);
    const unstyled = exact.filter((name) => !cssClasses.has(name) && !MARKUP_HOOKS.includes(name));
    expect(unstyled, `нет правил для ${unstyled.join(', ')}`).toEqual([]);
    for (const prefix of dynamic) {
      expect([...cssClasses].some((name) => name.startsWith(prefix)), `динамическое семейство ${prefix}* не стилюется`).toBe(true);
    }
  });

  it('у каждого правила CSS есть потребитель в клиенте', () => {
    const { exact, dynamic } = classTokens(rendered);
    const dead = [...cssClasses].filter((name) => !exact.includes(name) && !dynamic.some((prefix) => name.startsWith(prefix)));
    expect(dead, `правил без потребителей: ${dead.join(', ')}`).toEqual([]);
  });
});
