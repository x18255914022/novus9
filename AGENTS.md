# AGENTS.md

## Документация

Полная вики проекта лежит в репозитории: `docs/wiki/` (87 страниц, экспорт Qoder Repo Wiki).
Карта разделов и порядок чтения — `docs/wiki/README.md`.

| Задача | Куда смотреть |
|---|---|
| быстро запустить проект | `docs/wiki/getting-started.md` |
| общая схема, слои, потоки данных | `docs/wiki/project-overview.md`, `docs/wiki/technology-stack/` |
| эндпоинты HTTP | `docs/wiki/api-reference/` |
| WebSocket-протокол | `docs/wiki/websocket-api.md` |
| таблицы и миграции | `docs/wiki/data-model.md` |
| игровые системы (квоты, база, приказы, экономика фракций) | `docs/wiki/gameplay-systems/` |
| генератор астероида и жилы | `docs/wiki/gameplay-systems/asteroid-generator.md` |
| клиент, сцена шахты, HUD, дизайн-токены | `docs/wiki/frontend-application/`, `docs/wiki/design-tokens/` |
| симулятор в `shared/` | `docs/wiki/shared-library/` |
| сезон, ЧВ, десант | `docs/wiki/gameplay-systems/factions-chip-war-season.md`, `docs/wiki/gameplay-systems/desant-token-and-live-feed.md` |
| переменные окружения | `docs/wiki/backend-service/server-boot-configuration.md`, `docs/wiki/shared-library/shared-types-and-config.md` |
| тесты и сборка | `docs/wiki/testing-strategy.md`, `docs/wiki/deployment.md` |
| админ-дашборд экономики и игроков | `apps/admin/README.md`, `docs/superpowers/specs/2026-12-24-admin-dashboard-design.md` |

Вики описывает состояние на коммите, указанном в front-matter каждой страницы
(`baseline_commit`). Если код ушёл вперёд — сначала сверяйте с источниками.

## Правила работы с docs/wiki

- Файлы в `docs/wiki/` — производные от генерации Qoder, не редактируйте их вручную: правки
  перезапишет следующий экспорт. Меняйте `DESIGN.md`, `README.md` или вики в Qoder.
- Обновление: перегенерировать Repo Wiki в Qoder, затем из корня

  ```bash
  node scripts/export-repowiki.mjs
  ```

  Скрипт перезаписывает `docs/wiki/` целиком; `--db <path>` — если база Qoder в другом месте.
- Ссылки вида `[файл](../../apps/server/src/app.ts)` в страницах относительные, они ведут к
  реальному коду — читайте источник вместо догадок.
- Страницы вики про админ-дашборд появятся после перегенерации вики в Qoder и экспорта
  `node scripts/export-repowiki.mjs`; до этого их в `docs/wiki/` нет.

## Генератор астероида

Форма астероида и её 2.5D-отрисовка вынесены в отдельные модули: правьте их,
не трогая код сцены.

| Что | Где |
|---|---|
| ручки формы: контур, кратеры, узлы, рельеф | `shared/src/asteroid/tuning.ts` |
| сама форма | `shared/src/asteroid/shape.ts` |
| расстановка узлов (места под жилы) | `shared/src/asteroid/nodes.ts` |
| ручки вида: сплющивание, рельеф, глубина, жилы | `apps/client/src/asteroid/tuning.ts` |
| отрисовка тела | `apps/client/src/asteroid/body.ts` |

Значения ручек и порядок обращений к случайности заданы так, что правка формы не
меняет форму астероидов у существующих игроков: индексы жил остаются теми же.

Правки видно сразу на странице превью (только dev-сервер, в прод-сборку она не
входит): http://localhost:5173/preview/asteroid.html — страница рисует астероиды
на нескольких сидах и печатает текущие значения всех ручек.

## Команды

См. таблицу в `README.md`, раздел «Команды». Коротко:

```bash
bun install
bun run test                             # Vitest: shared, server, client, admin
bun run dev:server && bun run dev:client # сервер :3000, Vite :5173
bun run dev:admin                        # сервер дашборда: ADMIN_PORT → PORT → 3100
bun run dev:admin:web                    # Vite дашборда :5174
bun run build && bun run e2e             # браузерный прогон требует собранного клиента
```

Node.js 22 или новее (проверено на 24); `better-sqlite3` ставится готовой сборкой. База по умолчанию —
`data/novus.sqlite`; `apps/server/data` и `*.sqlite` в `.gitignore`.
