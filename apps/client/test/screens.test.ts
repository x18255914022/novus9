import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_DRILL_LEVEL, PROCESS_BATCH, TELEPORT_MAX_SEND, createPlayerState, type PlayerState } from '@novus/shared';

const { requests, server } = vi.hoisted(() => ({
  requests: [] as string[],
  // Что «отдаёт» сервер на /api/commands: тест подменяет список приказов перед рендером.
  server: { commands: [] as unknown[] }
}));

vi.mock('../src/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/api')>();
  const { createPlayerState } = await import('@novus/shared');
  return {
    ...actual,
    request: vi.fn(async (_method: string, path: string) => {
      requests.push(path);
      if (path === '/api/commands') {
        const player = { ...createPlayerState('srv', 'Сервер', 'crystal', 0), commands: server.commands };
        return { player, commands: server.commands, slots: 1 };
      }
      if (path === '/api/faction') {
        return {
          factions: [
            { id: 'crystal', pot: 10, seasonScore: 0, drill5Count: 0 },
            { id: 'vortex', pot: 0, seasonScore: 0, drill5Count: 0 },
            { id: 'shadow', pot: 0, seasonScore: 0, drill5Count: 0 }
          ],
          ranking: []
        };
      }
      if (path === '/api/season') return { season: { state: 'pending' }, nextChipWarAt: Date.now() + 3_600_000, depositOpen: false };
      throw new actual.ApiError(404, { error: 'unexpected' });
    })
  };
});

import { ApiError } from '../src/api';
import type { BaseBuilding } from '../src/ui/baseScene';
import { store } from '../src/store';
import { errorText } from '../src/ui/format';
import { html, renderScreen } from '../src/ui/screens';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', Date.now()), ...overrides };
}

/**
 * Разметка «Базы»: вкладка сцены, а в шторке — карточка выбранного здания.
 * Карточки зданий живут в шторке, поэтому здание указывается явно.
 */
function baseHtml(player: PlayerState, building: BaseBuilding | null = null, depositOpen = false): string {
  return html(player, 'base', { depositOpen, baseTab: 'scene', baseBuilding: building });
}

/** Заглушка корня экрана: разметки нет, обработчикам нечего привязывать. */
function fakeRoot(): HTMLElement {
  return { dataset: {}, innerHTML: '', querySelector: () => null, querySelectorAll: () => [] } as unknown as HTMLElement;
}

beforeEach(() => {
  requests.length = 0;
  server.commands = [];
});

describe('экраны', () => {
  it('до первой ЧВ на экране Высадки нет жетона', () => {
    const markup = html(makePlayer(), 'desant', { seasonState: 'pending', nextChipWarAt: Date.now() + 1000 });
    expect(markup).not.toContain('desant-token');
    expect(markup).toContain('Сезон начнётся с первой чип-войны');
  });

  it('до первой ЧВ экран Высадки не запрашивает жетон', async () => {
    store.setPlayer(makePlayer());
    await renderScreen('desant', fakeRoot());
    expect(requests).toContain('/api/faction');
    expect(requests).not.toContain('/api/desant');
  });

  it('пока в рейтинге нет мест, профиль не показывает место', () => {
    const markup = html(makePlayer(), 'profile', { factions: [{ id: 'crystal', pot: 10, seasonScore: 0, drill5Count: 0 }], ranking: [] });
    expect(markup).not.toContain('место');
    expect(markup).toContain(`буров ${MAX_DRILL_LEVEL} ур.`);
  });

  it('кнопка улучшения неактивна без руды и при максимуме', () => {
    expect(baseHtml(makePlayer(), 'storage')).toContain('data-upgrade="storage" disabled');
    const rich = makePlayer({ stock: { '1:black': 100 } });
    expect(baseHtml(rich, 'storage')).not.toContain('data-upgrade="storage" disabled');
    const maxed = makePlayer({ structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 } });
    const markup = baseHtml(maxed, 'storage');
    expect(markup).toContain('data-upgrade="storage" disabled');
    expect(markup).toContain('Максимальный уровень');
  });

  it('сцена рисует канвас, а шторка показывает карточку выбранного здания', () => {
    const empty = baseHtml(makePlayer());
    expect(empty).toContain('id="base-canvas"');
    expect(empty).toContain('Тапните по зданию');
    const storage = baseHtml(makePlayer(), 'storage');
    expect(storage).toContain('Хранилище');
    expect(storage).toContain('data-upgrade="storage"');
    // Карточка чужого здания в шторке не показывается.
    expect(storage).not.toContain('data-action="send"');
    expect(baseHtml(makePlayer(), 'teleport')).toContain('data-action="send"');
  });

  it('карта улучшений показывает здания базы и радар', () => {
    const markup = html(makePlayer({ stock: { '1:rare': 120 } }), 'base', { baseTab: 'map' });
    expect(markup).toContain('Карта улучшений');
    for (const id of ['storage', 'reactor', 'comm', 'teleport']) {
      expect(markup).toContain(`data-upgrade="${id}"`);
    }
    expect(markup).not.toContain('data-upgrade="processor"');
    expect(markup).not.toContain('data-branch-upgrade');
    expect(markup).toContain('data-action="upgrade-radar"');
  });

  it('переработка показывает шанс с учётом уровня станции', () => {
    expect(baseHtml(makePlayer(), 'processor')).toContain('Шанс 17%');
    const upgraded = makePlayer({ processor: { auto: 2, smelt: 1 } });
    expect(baseHtml(upgraded, 'processor')).toContain('Шанс 20%');
  });

  it('на «Базе» две ветки станции переработки: авто-переработка и переплавка', () => {
    const markup = baseHtml(makePlayer(), 'processor');
    expect(markup).toContain('Авто-переработка');
    expect(markup).toContain('Переплавка');
    expect(markup).toContain('data-branch-upgrade="auto"');
    expect(markup).toContain('data-branch-upgrade="smelt"');
    expect(markup).toContain('id="auto-level"');
    expect(markup).toContain('id="auto-color"');
    expect(markup).toContain('id="smelt-level"');
    expect(markup).toContain('id="smelt-color"');
    expect(markup).toContain('data-action="auto-process"');
    expect(markup).toContain('data-action="auto-mode"');
    expect(markup).toContain('Настроить авто');
    expect(markup).toContain('Авто: самый обильный');
    expect(markup).toContain('data-action="smelt" disabled');
    expect(markup).toContain('Переплавить 10 → 1');
    expect(markup).toContain('+3% к шансу, попытка раз в 60 мин');
    expect(markup).toContain('открыто до +1→+2');
  });

  it('ветки переработки качаются по общей лестнице и показывают таймер стройки', () => {
    const plain = baseHtml(makePlayer(), 'processor');
    expect(plain).toContain('data-branch-upgrade="auto" disabled');
    expect(plain).toContain('data-branch-upgrade="smelt" disabled');
    expect(plain).toContain('Есть 0 из 100 редкая +1');

    const rich = baseHtml(makePlayer({ stock: { '1:rare': 100 } }), 'processor');
    expect(rich).not.toContain('data-branch-upgrade="auto" disabled');
    expect(rich).not.toContain('data-branch-upgrade="smelt" disabled');
    expect(rich).toContain('Улучшить: 100 редкая +1');

    const building = baseHtml(makePlayer({ buildReadyAt: { 'processor-auto': Date.now() + (15 * 60 + 30) * 1000 } }), 'processor');
    expect(building).toContain('data-branch-upgrade="auto" disabled');
    expect(building).toContain('Строится · 15 мин');

    const smeltMax = baseHtml(makePlayer({ processor: { auto: 1, smelt: 4 } }), 'processor');
    expect(smeltMax).toContain('открыты все ступени +1→+5');
    expect(smeltMax).toContain('Максимальный уровень');
  });

  it('авто-переработка показывает текущий выбор и выпадающие списки', () => {
    const fixed = baseHtml(makePlayer({ autoProcess: { level: 2, color: 'blue' } }), 'processor');
    expect(fixed).toContain('Сейчас: +2 синяя');
    expect(fixed).toContain('<option value="2" selected>+2</option>');
    expect(fixed).toContain('<option value="blue" selected>синяя</option>');

    const auto = baseHtml(makePlayer({ autoProcess: { mode: 'auto' } }), 'processor');
    expect(auto).toContain('Сейчас: авто: самый обильный вид руды');
  });

  it('переплавка объясняет недоступность и открывает ступени по уровню ветки', () => {
    const plain = baseHtml(makePlayer(), 'processor');
    expect(plain).toContain('Нужно 10 красная +1 — не хватает 10');
    expect(plain).toContain('<select id="smelt-level"><option value="1" selected>+1</option></select>');

    const rich = baseHtml(makePlayer({ stock: { '1:red': 10 } }), 'processor');
    expect(rich).not.toContain('data-action="smelt" disabled');
    expect(rich).toContain('Готово: 10 красная +1 → 1 красная +2');

    const upgraded = baseHtml(makePlayer({ processor: { auto: 1, smelt: 2 } }), 'processor');
    expect(upgraded).toContain('<select id="smelt-level"><option value="1" selected>+1</option><option value="2">+2</option></select>');
    expect(upgraded).toContain('открыто до +2→+3');
    expect(upgraded).toContain('Улучшить: 200 редкая +2 + 50 красная +1');
  });

  it('база показывает таймеры строек и второстепенную руду в цене', () => {
    const markup = baseHtml(makePlayer({ structures: { storage: 2, reactor: 1, comm: 1, teleport: 1 }, stock: { '2:black': 200, '1:red': 50 } }), 'storage');
    expect(markup).toContain('Улучшить: 200 чёрная +2 + 50 красная +1');
    expect(markup).toContain('Есть 200 из 200 чёрная +2 и 50 из 50 красная +1');

    const building = baseHtml(makePlayer({ buildReadyAt: { storage: Date.now() + (15 * 60 + 30) * 1000 } }), 'storage');
    expect(building).toContain('Строится · 15 мин');
    expect(building).toContain('data-upgrade="storage" disabled');
    expect(building).toContain('Идёт строительство');

    const map = html(makePlayer({ buildReadyAt: { reactor: Date.now() + (3 * 3600 + 30 * 60) * 1000 } }), 'base', { baseTab: 'map' });
    expect(map).toContain('Строится · 3 ч 30 мин');
    expect(map).toContain('data-upgrade="reactor" disabled');
  });

  it('радар улучшается на «Базе» за редкую руду и показывает скидку 2 уровня', () => {
    const plain = baseHtml(makePlayer(), 'radar');
    expect(plain).toContain('data-action="upgrade-radar" disabled');
    expect(plain).toContain('Есть 0 из 20 редкая +1');
    expect(plain).toContain('На 2 ур.: скан 10 энергии и авто-скан');
    const rich = makePlayer({ stock: { '1:rare': 20 } });
    expect(baseHtml(rich, 'radar')).not.toContain('data-action="upgrade-radar" disabled');
    const maxed = baseHtml(makePlayer({ radar: 2 }), 'radar');
    expect(maxed).toContain('data-action="upgrade-radar" disabled');
    expect(maxed).toContain('Скан жилы: 10 энергии');
    expect(maxed).toContain('Авто-скан включается во вкладке «Автоматизация»');
  });

  it('на «Базе» есть вкладка «Автоматизация» с тумблером авто-скана', () => {
    const main = baseHtml(makePlayer());
    expect(main).toContain('data-base-tab="scene" aria-pressed="true"');
    expect(main).toContain('data-base-tab="automation" aria-pressed="false"');
    expect(main).not.toContain('data-action="autoscan"');
    const locked = html(makePlayer(), 'base', { depositOpen: false, baseTab: 'automation' });
    expect(locked).toContain('data-base-tab="automation" aria-pressed="true"');
    expect(locked).toContain('data-action="autoscan" checked disabled');
    expect(locked).toContain('Откроется на 2 уровне радара');
    const auto = html(makePlayer({ radar: 2, autoScan: true }), 'base', { depositOpen: false, baseTab: 'automation' });
    expect(auto).toContain('data-action="autoscan" checked');
    expect(auto).not.toContain('data-action="autoscan" checked disabled');
    expect(auto).toContain('Радар сам ищет жилы за 10 энергии');
    const off = html(makePlayer({ radar: 2, autoScan: false }), 'base', { depositOpen: false, baseTab: 'automation' });
    expect(off).toContain('Выключен — жилы ищутся только вручную');
    expect(off).not.toContain('data-action="autoscan" checked');
  });

  it('подписи берут числа из конфига', () => {
    expect(baseHtml(makePlayer({ stock: { '1:red': 10 } }), 'processor')).toContain(`Переработать ${PROCESS_BATCH}`);
    expect(baseHtml(makePlayer({ stock: { '1:red': 10 } }), 'teleport')).toContain(`Отправить до ${TELEPORT_MAX_SEND[1]} руды`);
  });

  it('сдача недоступна вне окна и с пустым хранилищем', () => {
    expect(baseHtml(makePlayer({ stock: { '1:red': 10 } }), 'teleport')).toContain('data-action="send" disabled');
    expect(baseHtml(makePlayer(), 'teleport', true)).toContain('data-action="send" disabled');
    expect(baseHtml(makePlayer({ stock: { '1:red': 10 } }), 'teleport', true)).not.toContain('data-action="send" disabled');
  });

  it('сдача недоступна без энергии на отправку', () => {
    const markup = baseHtml(makePlayer({ stock: { '1:red': 100 }, energy: 1 }), 'teleport', true);
    expect(markup).toContain('data-action="send" disabled');
    expect(markup).toContain('Нужно 200 энергии');
  });

  it('сдача учитывает энергию, накопленную до следующего опроса', () => {
    const markup = baseHtml(makePlayer({ stock: { '1:red': 100 }, energy: 1, energyAt: Date.now() - 3_600_000 }), 'teleport', true);
    expect(markup).not.toContain('data-action="send" disabled');
    expect(markup).toContain('Окно сдачи открыто');
  });

  it('имя игрока не ломает разметку', () => {
    const markup = html(makePlayer({ name: '<b>Вася</b>' }), 'profile', { factions: [], ranking: [] });
    expect(markup).toContain('&lt;b&gt;Вася&lt;/b&gt;');
    expect(markup).not.toContain('<b>Вася</b>');
  });

  it('без свободного слота «Надеть» неактивна', () => {
    const full = makePlayer({
      drill: 1,
      enhancers: [
        { id: 'e1', type: 'might', level: 1, slot: 0 },
        { id: 'e2', type: 'flow', level: 1, slot: null }
      ]
    });
    expect(html(full, 'drill', {})).toContain('data-equip="e2" disabled');
    const free = makePlayer({ drill: 1, enhancers: [{ id: 'e2', type: 'flow', level: 1, slot: null }] });
    expect(html(free, 'drill', {})).not.toContain('data-equip="e2" disabled');
  });

  it('однотипный усилитель второй раз не надеть', () => {
    const state = makePlayer({
      drill: 3,
      enhancers: [
        { id: 'e1', type: 'might', level: 1, slot: 0 },
        { id: 'e2', type: 'might', level: 2, slot: null }
      ]
    });
    const markup = html(state, 'drill', {});
    expect(markup).toContain('data-equip="e2" disabled');
    expect(markup).toContain('Такой усилитель уже надет');
  });

  it('экран «Бур» объясняет, что усилитель делает', () => {
    const markup = html(
      makePlayer({ drill: 1, enhancers: [{ id: 'e1', type: 'might', level: 2, slot: 0 }] }),
      'drill',
      {}
    );
    expect(markup).toContain('Сила тапа +1 за уровень');
  });

  it('у каждого действия на «Базе» видно, сколько руды есть', () => {
    const player = makePlayer({ stock: { '1:red': 7, '2:blue': 40 } });
    // Улучшение: сколько есть из цены.
    expect(baseHtml(player, 'storage')).toContain('Есть 0 из 100 чёрная +1');
    // Переработка: сколько есть из партии и чего не хватает.
    expect(baseHtml(player, 'processor')).toContain('Есть 7 из 10 красная +1 — не хватает 3');
    // Телепорт: сколько руды на складе.
    expect(baseHtml(player, 'teleport')).toContain('На складе: 47 руды');
  });

  it('склад показывает руду по уровням и только те цвета, что есть', () => {
    const markup = html(makePlayer({ stock: { '1:red': 7, '2:blue': 40 } }), 'base', { depositOpen: true });
    expect(markup).toContain('Склад');
    expect(markup).toContain('stock-item');
    expect(markup).not.toContain('Пока пуст');
    const empty = html(makePlayer(), 'base', { depositOpen: true });
    expect(empty).toContain('Пока пуст');
  });

  it('на «Связи» тоже виден склад: приказы на переработку и сдачу считают руду', () => {
    const markup = html(makePlayer({ stock: { '1:red': 7 } }), 'comm', {});
    expect(markup).toContain('Склад');
  });

  it('на «Связи» над приказами виден блок ежедневных контрактов', () => {
    const markup = html(makePlayer(), 'comm', {});
    expect(markup).toContain('Ежедневные контракты');
    expect(markup).toContain('серия 0 дн.');
    expect(markup).toContain('сброс через');
    expect(markup).toContain('Добыть руду');
    expect(markup).toContain('Переработать руду');
    expect(markup).toContain('Приказ или сдача руды');
    expect(markup).toContain('Награда: 150 энергии');
    expect(markup).toContain('Награда: 15 редкой');
    expect(markup).toContain('Награда: 10 вклада');
    expect(markup).toContain('data-daily-claim="mine" disabled');
    expect(markup).toContain('За все три: +300 энергии и серия');
    // Контракты идут выше списка приказов.
    expect(markup.indexOf('Ежедневные контракты')).toBeLessThan(markup.indexOf('Приказов нет'));
  });

  it('прогресс контракта открывает кнопку «Забрать», а забранный помечается «получено»', () => {
    const base = makePlayer();
    const done = makePlayer({ daily: { ...base.daily, mined: 500 } });
    const markup = html(done, 'comm', {});
    expect(markup).toContain('<b>500/500</b>');
    expect(markup).toContain('width:100%');
    expect(markup).not.toContain('data-daily-claim="mine" disabled');
    expect(markup).toContain('data-daily-claim="process" disabled');

    const claimed = makePlayer({
      daily: { ...base.daily, streak: 3, contracts: base.daily.contracts.map((c) => ({ ...c, claimed: true })) }
    });
    const complete = html(claimed, 'comm', {});
    expect(complete).toContain('серия 3 дн.');
    expect(complete).toContain('Дневная норма выполнена');
    expect(complete).toContain('получено');
    expect(complete).not.toContain('data-daily-claim=');
  });

  it('приказ или сдача руды двигают контракт «Приказ или сдача руды»', () => {
    const base = makePlayer();
    const deposited = makePlayer({ daily: { ...base.daily, deposited: 300 } });
    const markup = html(deposited, 'comm', {});
    expect(markup).toContain('<b>300/300</b>');
    expect(markup).not.toContain('data-daily-claim="deposit" disabled');
  });

  it('на экране «Профиль» есть настройки звука, вибрации и тряски', () => {
    const markup = html(makePlayer(), 'profile', { factions: [], ranking: [] });
    expect(markup).toContain('data-setting="sound"');
    expect(markup).toContain('data-setting="haptics"');
    expect(markup).toContain('data-setting="shake"');
  });

  it('на экране «Высадка» есть возврат в профиль', () => {
    const markup = html(makePlayer(), 'desant', { seasonState: 'pending', nextChipWarAt: Date.now() + 1000 });
    expect(markup).toContain('data-action="back"');
  });

  it('вкладка «Автоматизация» объясняет, работает ли авто-тап и почему стоит', () => {
    const automation = (p: PlayerState) => html(p, 'base', { depositOpen: false, baseTab: 'automation' });
    // Базовая скорость есть у всех: тумблер работает и без усилителей.
    const plain = automation(makePlayer());
    expect(plain).toContain('data-action="autotap" checked');
    expect(plain).toContain('1 в секунду');
    expect(plain).not.toContain('data-action="autotap" checked disabled');
    const withFlow = makePlayer({ drill: 1, enhancers: [{ id: 'e1', type: 'flow', level: 1, slot: 0 }] });
    expect(automation(withFlow)).toContain('2 в секунду');
    // Склад полон: авто-тап стоит, и это написано прямо под тумблером.
    const full = { ...withFlow, stock: { '1:red': 500 } };
    expect(automation(full)).toContain('Хранилище полно');
    const off = { ...withFlow, autoTap: false };
    expect(automation(off)).toContain('Выключен');
    // Жилы кончились — авто-тап стоит, и экран говорит, что делать.
    const noVeins = { ...withFlow, veins: [] };
    expect(automation(noVeins)).toContain('Нет жил — запустите радар');
    // На экране «Бур» тумблера авто-тапа больше нет — он перенесён на «Базу».
    expect(html(withFlow, 'drill', {})).not.toContain('data-action="autotap"');
  });

  it('экран «Связь» забирает приказы у сервера', async () => {
    store.setPlayer(makePlayer());
    const root = fakeRoot();
    await renderScreen('comm', root);
    expect(requests).toContain('/api/commands');
    expect(root.dataset.tab).toBe('comm');
    expect(root.innerHTML).toContain('Приказов нет');
  });

  it('экран «Связь» рисует приказ, пришедший в ответе, даже если в сторе его не было', async () => {
    store.setPlayer(makePlayer());
    server.commands = [
      {
        id: 'srv-1',
        kind: 'mine',
        color: 'red',
        oreLevel: 1,
        target: 5,
        progress: 0,
        rewardContribution: 1,
        rewardEnergy: 50,
        expiresAt: Date.now() + 3_600_000,
        accepted: false
      }
    ];
    const root = fakeRoot();
    await renderScreen('comm', root);
    expect(root.innerHTML).toContain('data-accept="srv-1"');
  });

  it('«Переработать» неактивна, пока руды меньше партии', () => {
    const few = makePlayer({ stock: { '1:red': PROCESS_BATCH - 1 } });
    expect(baseHtml(few, 'processor')).toContain('data-action="process" disabled');
    const enough = makePlayer({ stock: { '1:red': PROCESS_BATCH } });
    expect(baseHtml(enough, 'processor')).not.toContain('data-action="process" disabled');
  });

  it('«Высадка» без второй игры показывает таймер до ЧВ', () => {
    const markup = html(makePlayer(), 'desant', { seasonState: 'active', nextChipWarAt: Date.now() + 3_600_000, place: 2, multiplier: 1.2 });
    expect(markup).toContain('Вторая игра ещё не открыта');
    expect(markup).toContain('Ближайшая ЧВ через');
    const withGame = html(makePlayer(), 'desant', { seasonState: 'active', nextChipWarAt: Date.now(), secondGameUrl: 'https://game.example/' });
    expect(withGame).toContain('Перейти во вторую игру');
    expect(withGame).not.toContain('Ближайшая ЧВ через');
  });

  it('ссылка на вторую игру и жетон экранируются', () => {
    const markup = html(makePlayer(), 'desant', {
      seasonState: 'active',
      secondGameUrl: 'https://x.example/?a=1&b="2"',
      token: '<script>alert(1)</script>'
    });
    expect(markup).toContain('href="https://x.example/?a=1&amp;b=&quot;2&quot;"');
    expect(markup).not.toContain('<script>alert(1)</script>');
    expect(markup).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('текст отказа понятен игроку', () => {
    expect(errorText(new ApiError(403, { error: 'deposit window closed' }))).toContain('Окно сдачи закрыто');
    expect(errorText(new ApiError(400, { error: 'invalid action' }))).toContain('Не хватает ресурсов');
    expect(errorText(new ApiError(400, { error: 'not enough energy' }))).toContain('Не хватает энергии');
    expect(errorText(new ApiError(400, { error: 'max veins' }))).toContain('Все жилы уже найдены');
    expect(errorText(new ApiError(400, { error: 'no free spot' }))).toContain('нет свободного места');
    expect(errorText(new TypeError('network'))).toContain('соединение');
  });
});
