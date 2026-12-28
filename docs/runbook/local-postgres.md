# Локальный PostgreSQL для «Новус-9»

## Поднять базу

Из корня репозитория:

```bash
docker compose up -d postgres
docker compose ps
```

Сервис `postgres` — это `postgres:16-alpine` с базой `novus` и пользователем
`novus` (пароль `novus`), порт хоста `5432` (переопределяется `POSTGRES_PORT`).
Данные лежат в именованном томе `novus9_novus_pgdata`.

Проверка готовности:

```bash
docker compose exec postgres pg_isready -U novus -d novus
```

Если 5432 на машине занят другим Postgres, задайте другой порт:

```bash
$env:POSTGRES_PORT = "5432"   # PowerShell; в bash: POSTGRES_PORT=5432
```

и поправьте `DATABASE_URL`/`TEST_DATABASE_URL` в `.env`.

## Переменные окружения

Скопируйте шаблон и подставьте значения:

```bash
cp .env.example .env
```

Минимально для локального запуска сервера:

```text
DATABASE_URL=postgres://novus:novus@localhost:5432/novus
ALLOW_DEV_AUTH=1
```

## Миграции

Схема и SQL-миграции лежат в `apps/server/src/persistence/db/schema.ts` и
`apps/server/drizzle/`.

```bash
cd apps/server
bun run db:generate    # сгенерировать новую миграцию по schema.ts (drizzle-kit generate)
bun run db:deploy      # накатить миграции на DATABASE_URL (программный migrate)
bun run db:migrate     # то же через drizzle-kit migrate
```

`db:deploy` не зависит от текущего каталога: папка `drizzle` ищется относительно
скрипта. Перед релизной миграцией снимите бэкап (`pg_dump -Fc`).

## Интеграционные тесты

Тесты с суффиксом `*.pg.test.ts` пропускаются, если не задан `TEST_DATABASE_URL`.
Каждый файл создаёт себе временную базу `novus_t_<random>` на сервере из
`TEST_DATABASE_URL`, накатывает миграции и удаляет её после прогона; база из URL
не изменяется.

```bash
$env:TEST_DATABASE_URL = "postgres://novus:novus@localhost:5432/novus"
bun run test:integration
```

## Остановка и очистка

```bash
docker compose stop postgres      # остановить, данные сохранятся
docker compose down               # остановить и удалить контейнер, том сохранится
docker compose down -v            # удалить и контейнер, и том с данными
```

## Миграция данных из SQLite

Старая база читается только на чтение:

```bash
cd apps/server
bun run migrate:sqlite --source data/novus.sqlite --dry-run
bun run migrate:sqlite --source data/novus.sqlite
```

Скрипт идемпотентен, пишет отчёт по таблицам и сверяет контрольные суммы.
Подробности — в `docs/runbook/` и ADR `docs/superpowers/specs/2026-12-25-production-architecture.md`.
