---
version: alpha
name: Novus-9
description: Тёмный sci-fi терминал портретной 9:16 idle-игры в формате мини-приложения. Палитра принадлежит shared/src/palette.ts, стили — apps/client/src/styles.css, канвас читает те же токены; Figma нет, поэтому источник истины — код, а равенство слоёв держит apps/client/test/design-system.test.ts.
colors:
  primary: "#3CA7D6"
  on-primary: "#0B121B"
  primary-pressed: "#1B5575"
  canvas: "#0C131D"
  surface: "#172333"
  surface-steel-hi: "#1D2D42"
  surface-recessed: "#0F1824"
  surface-dock: "#0E1622"
  letterbox: "#070C13"
  hairline: "#313F51"
  ink: "#EDF3FA"
  muted: "#8FA4BC"
  subtle: "#A3B8CE"
  warning: "#D98A3C"
  success: "#3CC68A"
  danger: "#D15A52"
  accent-cyan-hi: "#66C4EC"
  accent-cyan-deep: "#1B5575"
  accent-gold: "#C89D54"
  accent-gold-hi: "#E6C37E"
  accent-purple: "#7C5CE0"
  cta-gold-a: "#D8AF63"
  cta-gold-b: "#A87D36"
  ore-red: "#E85D55"
  ore-blue: "#3CA7D6"
  ore-green: "#3CC68A"
  ore-black: "#B8CADF"
  ore-rare: "#E6B85C"
  level-1: "#6E829C"
  level-2: "#66C4EC"
  level-3: "#7C5CE0"
  level-4: "#C89D54"
  level-5: "#D98A3C"
typography:
  display:
    fontFamily: "'Tektur', 'Inter', system-ui, sans-serif"
    fontSize: 40px
    fontWeight: 800
    lineHeight: 1.04
    letterSpacing: 0.08em
  title:
    fontFamily: "'Tektur', 'Inter', system-ui, sans-serif"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: 0.04em
  section:
    fontFamily: "'Tektur', 'Inter', system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 1
    letterSpacing: 0.12em
  value:
    fontFamily: "'Tektur', 'Inter', system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 1
    letterSpacing: 0.07em
  body:
    fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: 0px
  body-lg:
    fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 1.45
    letterSpacing: 0px
  caption:
    fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: 0.03em
  micro:
    fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"
    fontSize: 9px
    fontWeight: 600
    lineHeight: 1
    letterSpacing: 0.14em
  canvas-label:
    fontFamily: "'Tektur', 'Inter', system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 1
    letterSpacing: 0.07em
  canvas-value:
    fontFamily: "'Tektur', 'Inter', system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 1
    letterSpacing: 0.07em
rounded:
  xs: 4px
  sm: 8px
  md: 10px
  lg: 14px
  sheet: 16px
  pill: 999px
spacing:
  1: 4px
  2: 6px
  3: 8px
  4: 12px
  5: 16px
  6: 20px
  edge: 12px
  edge-menu: 14px
motion:
  fast: 140ms
  base: 190ms
  slow: 240ms
  ease: "cubic-bezier(0.2, 0.8, 0.2, 1)"
components:
  c-panel:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.accent-cyan-hi} 24%"
    rounded: "{rounded.md}"
    padding: "12px"
  c-panel--hud:
    backgroundColor: "{colors.surface-recessed} 88%"
    borderColor: "{colors.accent-cyan-hi} 46%"
    rounded: "{rounded.md}"
    padding: "12px"
  c-btn:
    backgroundColor: "{colors.pill-dark}"
    borderColor: "{colors.accent-cyan-hi} 24%"
    rounded: "{rounded.sm}"
    height: 44px
    typography: "{typography.value}"
  c-btn--primary:
    backgroundColor: "linear-gradient(180deg, {colors.accent-cyan-hi}, {colors.primary})"
    textColor: "{colors.on-primary}"
  c-btn--gold:
    backgroundColor: "linear-gradient(180deg, {colors.cta-gold-a}, {colors.cta-gold-b})"
    textColor: "{colors.on-primary}"
  c-btn--dark:
    backgroundColor: "linear-gradient(180deg, {colors.surface-steel-hi}, {colors.surface-recessed})"
    textColor: "{colors.ink}"
  c-chip:
    backgroundColor: "{colors.surface-recessed} 88%"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    height: 28px
  c-chip--teal:
    backgroundColor: "{colors.success} 14%"
    textColor: "{colors.success-ink}"
  c-tabs:
    backgroundColor: "{colors.surface-recessed}"
    borderColor: "{colors.accent-cyan-hi} 24%"
    rounded: "{rounded.md}"
  c-tab:
    rounded: "7px"
    height: 38px
  c-title--hero:
    typography: "{typography.display}"
    gradient: "linear-gradient(180deg, {colors.ink}, {colors.accent-cyan-hi}, {colors.primary})"
---

## Обзор (Overview)

Новус-9 — портретная (9:16) idle-игра в формате мини-приложения VK/Telegram. Визуальная
система — **«Sci-Fi Терминал»**: обсидиановый фон, стальные поверхности, тактический циан как
единственный цвет действия, кибер-золото для валюты и арканный фиолетовый для редкости.
Визуальный язык перенесён из прототипа (в репозитории не хранится); код клиента — единственный
источник истины, равенство слоёв держит
[apps/client/test/design-system.test.ts](apps/client/test/design-system.test.ts).

Экран маленький, поэтому карточка и есть страница. Плотность высокая (текст 13–15px,
поля 8–12px), каждая нажимаемая зона — не ниже 44px.

**Покрытие источниками и уверенность**

| Источник | Статус | Уверенность |
|---|---|---|
| [shared/src/palette.ts](shared/src/palette.ts) | владелец палитры: единственный источник цветов | confirmed |
| [apps/client/src/styles.css](apps/client/src/styles.css) | авторитетный — единственный стилевой файл | confirmed |
| [apps/client/test/design-system.test.ts](apps/client/test/design-system.test.ts) | исполняет равенство CSS ↔ палитра и сверку классов | confirmed |
| [apps/client/src/ui/*.ts](apps/client/src/ui) | разметка, которая потребляет эти классы | confirmed |
| [apps/client/src/scenes/MineScene.ts](apps/client/src/scenes/MineScene.ts) | канвас шахты: читает палитру | confirmed |
| [apps/client/src/ui/baseScene.ts](apps/client/src/ui/baseScene.ts) | 2.5D-сцена базы: Canvas 2D, читает палитру | confirmed |
| Исторический прототип (удалён из репозитория) | канон визуального языка: референс, не источник истины | confirmed для решений |
| [docs/superpowers/specs/2026-12-22-sci-fi-terminal-port-design.md](docs/superpowers/specs/2026-12-22-sci-fi-terminal-port-design.md) | спека порта: решения, отклонения, риски | confirmed |
| Figma / экспорт токенов / Storybook | отсутствуют | — |

Утверждённого дизайнерского файла токенов со стороны дизайна нет: палитра выведена из кода и
положена обратно в код ([shared/src/palette.ts](shared/src/palette.ts)).

## Цвета (Colors)

Владелец цвета — `UI_COLORS`, `TERMINAL_HEX`, `ORE_HEX` и `LEVEL_HEX` в
[shared/src/palette.ts](shared/src/palette.ts): оттуда же берутся числа для Phaser. CSS объявляет
те же значения в `:root` под своими именами, а
[design-system.test.ts](apps/client/test/design-system.test.ts) падает, если они разошлись.

| Токен | CSS-переменная | Роль |
|---|---|---|
| `{colors.primary}` | `--accent` | все подтверждающие действия, активная вкладка, заполнение полос |
| `{colors.on-primary}` | `--on-accent` | текст на циане — контраст 6.7:1 |
| `{colors.primary-pressed}` | `--accent-pressed` | выбранная фракция в онбординге |
| `{colors.canvas}` | `--bg` | фон страницы **и** цвет утопленной дорожки |
| `{colors.surface}` | `--panel` | карточки, тост, навигация |
| `{colors.surface-steel-hi}` | `--surface-steel-hi` | верхний слой стальных поверхностей |
| `{colors.surface-recessed}` | `--surface-recessed` | углублённые дорожки и заполнение селектов |
| `{colors.surface-dock}` | `--surface-dock` | нижняя навигация |
| `{colors.letterbox}` | `--letterbox` | поля по бокам 9:16 колонки и край фонового градиента |
| `{colors.hairline}` | `--line` | базовая рамка |
| `{colors.ink}` | `--text` | основной текст |
| `{colors.muted}` | `--dim` | второстепенный текст: подписи, неактивная навигация |
| `{colors.subtle}` | `--why` | текст «почему кнопка выключена», заметнее muted |
| `{colors.warning}` | `--warn` | «хранилище полно», «авто-тап стоит» |
| `{colors.success}` / `{colors.danger}` | `--success` / `--danger` | канал тоста; отделены от цветов руды |
| `{colors.accent-cyan-hi}` | `--accent-cyan-hi` | верх градиента CTA, свечение, активная вкладка |
| `{colors.accent-gold}` | `--accent-gold` | валюта, редкая находка |
| `{colors.accent-purple}` | `--accent-purple` | редкость уровня 3 |
| `{colors.ore-*}` | `--red`, `--blue`, `--green`, `--black`, `--rare` | зеркало `ORE_HEX` |
| `{colors.level-*}` | `--lvl-1` … `--lvl-5` | зеркало `LEVEL_HEX`, обводка карточки и значка |

Полупрозрачные варианты (панели, контуры, вуали) записаны восьмизначным hex прямо в `:root`:
`--panel-glass`, `--panel-hud`, `--line-soft`, `--line-mid`, `--line-strong`,
`--line-inner`, `--line-neutral`, `--art-veil`, `--art-veil-soft`. Так они остаются
проверяемыми: тест требует, чтобы каждый цвет в `:root` был зарегистрирован в палитре.

Правила, важные при генерации кода:

- `{colors.primary}` — *единственный* цвет действия. Красный зарезервирован за ошибкой,
  золото — за валютой и «заблокировано, и вот почему».
- Цвет руды в DOM несут **PNG-иконки**, переменные `--red` … `--rare` — зеркало `ORE_HEX` и
  резерв для подписей на канвасе. Не окрашивать текст названия руды в DOM.
- `ORE_HEX.black = #B8CADF` выбран намеренно светлее `{colors.muted}`: прежнее значение
  совпадало с цветом нейтрального текста, и подпись «+N» чёрной руды не отличалась от
  служебного текста.
- `LEVEL_HEX.2 = #66C4EC`, а не `{colors.primary}`: иначе рамка предмета второго уровня
  совпала бы с цветом действия и с цветом синей руды.
- Кольца уровня `{colors.level-1}` … `{colors.level-5}` — намеренно *отдельная* палитра,
  чтобы рамка предмета не читалась как цвет руды.
- Контраст померен на реальных фонах: `{colors.ink}` на `{colors.surface}` = 13.6:1,
  `{colors.muted}` на `{colors.surface}` = 5.4:1, `{colors.on-primary}` на
  `{colors.primary}` = 6.7:1. Всё проходит WCAG 2.1 AA для основного текста.

## Типографика (Typography)

Два стека, оба вшиты в клиент как data URI в
[apps/client/src/styles/fonts.css](apps/client/src/styles/fonts.css):

- `--font-ui` — **Inter** (400–700): весь интерфейсный текст, подписи, списки.
- `--font-display` — **Tektur** (400–900): цифры, заголовки, кнопки, надписи на канвасе.

Exo 2 из канона **не используется**: в системе нет сетевых шрифтов, весь набор должен
лежать в репозитории. Tektur — ближайший по духу дисплейный шрифт канона.

Шкала размеров: `--fs-micro` 9px, `--fs-micro-lg` 10px, `--fs-body` 13px,
`--fs-body-lg` 15px, `--fs-value` 16px, `--fs-title` 18px, `--fs-hero` 40px.
Интерлиньяж `--lh-tight` 1.15 и `--lh-body` 1.45; трекинг `--ls-micro` 0.14em для
микро-подписей и `--ls-caps` 0.07em для капса.

Главное правило — выравнивание цифр, а не цвет шрифта:

```css
.chip, .stock-item, .quota-row > b { font-variant-numeric: tabular-nums; white-space: nowrap; }
```

В `{components.c-chip}` живёт обратный отсчёт, и пропорциональная цифра перекидывает всю
строку HUD на вторую. `levelBadge()` в [ui/format.ts](apps/client/src/ui/format.ts) рисует
римские цифры (`I`–`V`), никаких арабских.

## Раскладка (Layout)

- **Фиксированная колонка 9:16.** `#game` ограничен `max-width: calc(100dvh * 9 / 16)` и
  отцентрован внутри `{colors.letterbox}`. Раскладка *не* адаптивна к ширине: десктопное окно
  получает телефонный интерфейс с полями по бокам. Не добавлять десктопные брейкпоинты.
- **Три вертикальные зоны.** Сверху чипы HUD, посередине свободное поле канваса, внизу прижата
  панель квоты; `nav { height: 64px }` — постоянный пол, от которого панель отступает снизу те же
  64px. Канвас берёт границы из `freeArea()`, которая измеряет реальные DOM-боксы и заново
  публикует их на resize, — то есть **содержимое HUD двигает игровое поле**. Держать этот контракт
  ([ui/layout.ts](apps/client/src/ui/layout.ts)).
- **Экран «База» — вкладка «Сцена».** Внутри панели живёт Canvas 2D (`baseScene.ts`) с
  изометрической базой и шторкой внизу: тап по зданию открывает его карточку. Сцена — не
  отдельная Phaser-сцена, а слой внутри DOM-панели: иначе пришлось бы поднимать вторую игру.
- **Шкала отступов эмпирическая:** `--sp-1` 4px … `--sp-6` 20px, плюс `--edge` 12px и
  `--edge-menu` 14px по краям экрана.
- **Минимум для касания:** 44px для всего нажимаемого (`--tap`), 48px для необратимого
  подтверждения в онбординге; 34px на кнопке-чипе — единственное исключение. Все `height` во
  frontmatter объявлены как `min-height`, поэтому подпись может растянуть контрол, но не уронить
  его ниже порога.

## Глубина и слои (Elevation & Depth)

Глубина строится пятью приёмами:

1. **Обесцвеченный фон.** За `#app` и `#game` лежит орнамент микросхем (`--bg-circuit`,
   SVG data URI), за панелью — точечная сетка (`--dot-grid`).
2. **Световая среда сцены.** Канвас шахты рисует фон как Canvas-текстуру
   ([scenes/backdrop.ts](apps/client/src/scenes/backdrop.ts)): радиальный градиент со сталью в
   центре, сдвинутый к ключевому свету, → обсидиан → почти чёрный край (`#surface-steel-hi` →
   `#bg` → `#letterbox`); поверх — холодная дымка сверху слева, ореол за силуэтом астероида,
   детерминированная звёздная пыль и виньетка. Ключевой свет приходит сверху слева и на тело
   астероида ([asteroid/body.ts](apps/client/src/asteroid/body.ts)): грань ловит блик и уходит
   в тень справа снизу, стенка темнеет книзу, ободок горит на обращённых к свету сегментах.
3. **Полупрозрачные поверхности.** `--panel-glass` 78%, `--panel-hud` 88% — фон фракции
   просвечивает сквозь шторку и карточки.
4. **Внутренний блеск.** `--inner-bevel` (`inset 0 1px 0` тонкой линии) на всех
   стальных поверхностях.
5. **Сдержанное свечение.** `--glow-cyan`, `--glow-gold`, `--glow-purple` — только на
   главных действиях и акцентах; декоративных теней не добавлять.

Порядок слоёв: канвас внизу, `#ui { z-index: 1 }`, тост на `z-index: 5`. Phaser переносит свой
канвас последним ребёнком, поэтому явный `z-index` у `#ui` обязателен — убрать его, и
интерфейс провалится под канвас.

Указательные события для оверлея перевёрнуты: `#ui { pointer-events: none }` плюс
`#ui > * { pointer-events: auto }`, а `#ui > .toast` снова выключает их правилом с ID — иначе
специфичность `(1,0,0)` вернула бы тосту `auto`, и висящий 4 секунды тост перехватывал бы
тапы по навигации под ним.

## Формы (Shapes)

`{rounded.xs}` 4px — бейдж уровня и засечки карты; `{rounded.sm}` 8px — кнопки, чипы,
селекты; `{rounded.md}` 10px — карточки и панели; `{rounded.lg}` 14px — онбординг;
`{rounded.sheet}` 16px — шторка сцены; `{rounded.pill}` — полосы прогресса и вкладки
статуса.

## Компоненты (Components)

**API системы — имена классов.** Слой примитивов перенесён из каноновского
прототипа и применён в разметке:

| Класс | Место применения |
|---|---|
| `c-panel`, `c-panel--hud` | карточки панелей, блок квот, кнопки выбора фракции |
| `c-btn`, `--primary`, `--gold`, `--dark`, `--block`, `--text` | все кнопки клиента |
| `c-chip`, `--teal` | чипы HUD и статусы контрактов |
| `c-tabs`, `c-tab` | вкладки экрана «База» |
| `c-title--hero` | заголовок онбординга |

Правила канона без потребителей в продакшене (`c-slot`, `c-talics`, `c-status-banner`,
`c-currency`, `c-micro`, `c-hatch`, `c-sec`, `c-row`, `c-bar`) не переносятся — двусторонний
контракт классов в тесте не допускает правил без потребителей.

**Семантические классы отвечают только за раскладку**, вид задаёт компонент — так же, как в
каноне:

- `.card` — единственная содержательная единица вкладки; `.card.item` задаёт рамку по уровню
  предмета, `.card.mine` помечает строку своей фракции.
- `.hud-quota` — прижатый вниз контейнер; внутри по `.quota-row` на каждый цвет руды. Её высота
  меняется, и именно поэтому существует `freeArea()`.
- `.quota-row` и `.bar` — строка квоты и дорожка прогресса; заполнение — `<i>` внутри
  `<i class="bar">`, ширину задаёт inline `width: N%`.
- `.radar` — кнопка поиска жилы: длинная подпись, поэтому она остаётся обычным шрифтом.
- `.drill-ready` — главное действие шахты, золото и во всю ширину.
- `.base-view` и `.base-sheet` — канвас сцены базы и шторка с карточкой выбранного здания.
- `.upgrade-map`, `.map-node`, `.map-track`, `.map-step` — карта улучшений (шина микросхемы).
- `.stock-row`, `.stock-item` — склад: по строке на уровень руды, только те цвета, что есть.
- `.setting` — крупная зона нажатия тумблера.
- `.nav` — док терминала; активная вкладка выражена цветом и подчёркиванием.
- `.toast` — один слот, `role="status"`, 4000 мс, прижат сверху, чтобы не закрывать кнопки
  снизу; `kind` задаёт и цвет, и звук.
- `.hint`, `.warn` — временное обучение и предупреждение о полном хранилище.

Правило сброса кнопок переведено на `:where(#game) :where(button)`: с `#game` без `:where()`
он перебивал бы шрифт компонента по специфичности, и `c-btn` не действовал бы.

## Сцены (Canvas Scenes)

**Шахта** ([apps/client/src/scenes/MineScene.ts](apps/client/src/scenes/MineScene.ts)) — Phaser-сцена
внутри `#stage`. Визуальная модель перенесена из канона: радиальный фон, кольца сканера, жила
как мягкий ореол с плотным ядром и остатком тапов под ней, мега-жила как золотое кольцо с литерой
«М». Фон шахты ([apps/client/src/scenes/backdrop.ts](apps/client/src/scenes/backdrop.ts)) рисует
световую среду: дымку ключевого света сверху слева, ореол за силуэтом, звёздную пыль и виньетку;
тело астероида ([apps/client/src/asteroid/body.ts](apps/client/src/asteroid/body.ts)) освещено тем же
светом — ключевой блик на грани, падающая и контактная тени, ободок по обращённым к свету
сегментам. Игровая механика продакшена сохранена целиком: мега-жила с HP, авто-тап, авто-скан,
квоты и всплывающая добыча.

**База** ([apps/client/src/ui/baseScene.ts](apps/client/src/ui/baseScene.ts)) — Canvas 2D внутри
DOM-панели: изометрическая плита с тремя свободными участками, шесть процедурных зданий, рамка
фракции, подписи уровней. Уровни зданий, таймеры стройки и состав склада читаются из живого
`PlayerState` — новых серверных контрактов не потребовалось.

## Правила и запреты (Do's and Don'ts)

**Делать**

- Прежде чем писать новый селектор, переиспользовать компонент из `{components.…}`: API
  системы — имена классов, а не библиотека компонентов.
- Новый цвет появляется сначала в `shared/src/palette.ts`, затем как переменная в `:root`, и
  только потом как `var(--…)` в правиле. Hex-литералы вне `:root` запрещает
  [design-system.test.ts](apps/client/test/design-system.test.ts).
- Полупрозрачные варианты цвета задавать токеном (восьмизначный hex в `:root`), а не
  `rgba()` в правиле: так тест видит каждый цвет.
- Не давать строкам HUD переноситься: `white-space: nowrap` + `font-variant-numeric:
  tabular-nums`.
- Экранировать текст, придуманный игроком, через `escapeHtml()` перед вставкой —
  [ui/format.ts](apps/client/src/ui/format.ts). Вся разметка идёт через `innerHTML`.
- Учитывать настройки вибрации и тряски экрана и `prefers-reduced-motion` для любого нового
  «juice».

**Не делать**

- Не заводить цвета в `MineScene.ts` и `baseScene.ts` литералом: сцены импортируют
  `CANVAS_COLORS`, `ORE_HEX`, `TERMINAL_HEX` и `UI_COLORS`.
- Не вводить светлую тему и блок `prefers-color-scheme` — их нет.
- Не использовать красный для предупреждений: `{colors.warning}` значит «внимание, заблокировано»,
  `{colors.danger}` значит «действие не удалось».
- Не делать контрол меньше 44px и не собирать десктопную раскладку.
- Не перекрашивать многоцветный арт (здания, буры, фоны баз, астероид, иконки меню): палитра
  управляет интерфейсом, а не иллюстрациями.
- Не анимировать интерфейс через CSS-переходы там, где анимация живёт в твинах Phaser.

## Поведение по размерам экрана (Responsive Behavior)

Одна модель брейкпоинтов: колонка всегда 9:16 и масштабируется под высоту вьюпорта.
`html, body { overflow: hidden; user-select: none }` и
`viewport … maximum-scale=1, user-scalable=no` фиксируют поверхность — её нельзя ни
прокрутить, ни увеличить жестом. `-webkit-tap-highlight-color: transparent` убирает мобильную
вспышку нажатия.

`.panel` — единственная прокручиваемая область (`overflow-y: auto`), поэтому контент вкладки
может быть сколь угодно длинным; HUD и навигация не скроллятся никогда. Phaser работает в
режиме `Scale.RESIZE`, привязанный к `#game`, так что UI обязан переживать два события —
`resize` и `visibilitychange`; оба обработаны.

Только портрет. Телефон в альбомной ориентации получает ту же узкую колонку с
`{colors.letterbox}` по бокам; отдельной альбомной раскладки нет.

## Известные пробелы (Known Gaps)

1. **Цвета фракций в интерфейсе.** Фракция выражена фоновым артом `base-{faction}.png` и
   рамкой вокруг астероида; отдельного токена фракции в палитре нет.
2. **Зум отключён.** `user-scalable=no` блокирует pinch-zoom, что противоречит WCAG 1.4.4.
   Для мини-приложения это осознанно; записано, чтобы аудит доступности помечал это решением
   продукта, а не упущением.
3. **Нет favicon.** Единственный собранный `dist/index.html` не отдаёт иконку, и Chromium пишет
   `404 /favicon.ico` на каждой загрузке.
4. **Проверка `tabular-nums` не автоматизирована.**
   [apps/client/test/hud.test.ts](apps/client/test/hud.test.ts) достаёт ширины полос регуляркой,
   но CSS-свойство не проверяет.
5. **`stylelint` не подключён.** Тест ловит hex-литералы вне `:root`, но не ловит `rgba()`
   в правилах и не запрещает `!important` вне `prefers-reduced-motion`.

### Закрыто портом «Sci-Fi Терминала»

- **Фокус с клавиатуры** — `:focus-visible` на всех интерактивных элементах.
- **Состояние hover** — у кнопок, чипов, вкладок и навигации.
- **`prefers-reduced-motion` в CSS** — анимации и переходы схлопываются до 1ms.
- **Контраст выключенного текста** — неактивные кнопки держат `opacity: 0.55` плюс
  `saturate(0.4)` и соседнюю строку `.why` с причиной; причина отказа обязательна.
- **Полупрозрачные наслоения** — вынесены в токены палитры вместо inline `rgba()`.
- **Мёртвые правила и хуки без стилей** — двухсторонний контракт классов в тесте не допускает
  ни правила без потребителя, ни класса без правила.

## Защита от расхождения (Drift Prevention)

**Уже подключено**

- [apps/client/test/design-system.test.ts](apps/client/test/design-system.test.ts) — семь
  проверок: пять палитры (каждый `UI_COLORS` под своим именем, равенство `ORE_HEX` и
  `LEVEL_HEX`, каждый терминальный токен под своим именем, отсутствие лишних переменных в
  `:root`, запрет hex вне `:root`) и две проверки классов: «класс из разметки → есть правило»
  и «правило CSS → есть потребитель». Разметка берётся из настоящих `html()` и
  `renderHud()`, поэтому динамические классы вида `lvl-3` видны как есть; семейства из
  шаблонов (`lvl-${level}`) поддерживаются через префикс.
- Палитра живёт в [shared/src/palette.ts](shared/src/palette.ts), и `styles.css`, и канвасы
  читают её: смена цвета — одно место плюс два потребителя.
- [apps/server/test/e2e/smoke.mjs](apps/server/test/e2e/smoke.mjs) прогоняет собранный клиент в
  Chromium: тапы доходят до сервера, квота меняется, жилы не под панелью квоты, экраны
  открываются.

**Осталось**

- `stylelint` с `declaration-no-important` и запретом цветовых литералов вне `:root`.
- Проверка `tabular-nums` на числовых чипах.
- Когда появится Figma, экспортировать переменные и сверить их с блоком `colors:` отсюда; до
  этого авторитет — код.
- `docs/wiki/` генерируется из Qoder (см. [AGENTS.md](AGENTS.md)). Правки вносить сюда и
  перегенерировать вики, а не редактировать страницы вручную.
