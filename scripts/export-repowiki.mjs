#!/usr/bin/env node
// Exports the Qoder Repo Wiki (SQLite) into docs/wiki as Markdown.
// Re-run after regenerating the wiki in the Qoder UI to refresh the committed copy.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OUT_DIR = "docs/wiki";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function findDb() {
  const explicit = arg("db", "");
  if (explicit) return resolve(explicit);
  const base = join(process.env.USERPROFILE || process.env.HOME || "", ".qoder", "qoder-knowledge");
  if (!existsSync(base)) throw new Error(`no qoder-knowledge dir at ${base}; pass --db <wiki.v1.db>`);
  const dir = readdirSync(base).find((d) => d.startsWith(arg("project", "knowledge-novus9-")));
  if (!dir) throw new Error(`no knowledge dir matching the project under ${base}`);
  return join(base, dir, "wiki", "wiki.v1.db");
}

const dbPath = findDb();
const db = new DatabaseSync(dbPath, { readOnly: true });
const part = db.prepare("select * from partition order by last_accessed_at desc limit 1").get();
if (!part) throw new Error(`${dbPath}: no partition rows`);
if (!part.published_snapshot_id) throw new Error(`${dbPath}: partition has no published snapshot`);

const rows = db
  .prepare(
    `select id, parent_id, ordinal, title, content, meta from section
     where partition_id = ? and snapshot_id = ? order by ordinal, title`,
  )
  .all(part.id, part.published_snapshot_id);

const pages = rows.map((r) => {
  let meta = {};
  try {
    meta = JSON.parse(r.meta || "{}");
  } catch {
    /* meta is advisory */
  }
  return { ...r, meta, children: [] };
});
const byId = new Map(pages.map((p) => [p.id, p]));
const roots = pages.filter((p) => !p.parent_id || !byId.has(p.parent_id));
for (const p of pages) {
  const parent = p.parent_id ? byId.get(p.parent_id) : null;
  if (parent) parent.children.push(p);
}

const run = db.prepare("select target_commit from last_run where partition_id = ?").get(part.id);
const sourceCommit = run?.target_commit ?? "";

// A page with children becomes <slug>/index.md, a leaf becomes <slug>.md.
function assignPaths(page, dir, parent) {
  page.out = page.children.length ? join(dir, page.title) : dir;
  page.file = page.children.length ? join(page.out, "index.md") : `${join(dir, page.title)}.md`;
  page.parent = parent;
  for (const c of page.children) assignPaths(c, page.out, page);
}
for (const r of roots) assignPaths(r, OUT_DIR, null);

// file:// links in Qoder come in two flavours: repo-root relative ("docs/wiki/x.md",
// "/docs/wiki/x.md") and already relative to the page ("../../docs/wiki/x.md").
// Root-relative ones need the path back up to the repository root, page-relative ones
// are already correct for the exported tree.
function rewrite(content, pageDir) {
  const up = pageDir ? "../".repeat(pageDir.split(/[\\/]/).length) : "./";
  return content
    .replace(/\]\(file:\/\/([^)\s]+)(#[^)]*)?\)/g, (_m, p, anchor = "") => {
      if (p.startsWith("#")) return `](${p}${anchor ?? ""})`;
      const relative_ = p.startsWith("./") || p.startsWith("../");
      const path = relative_ ? p : `${up}${p.replace(/^\/+/, "")}`;
      return `](${path}${anchor ?? ""})`;
    })
    .replace(/\]\(file:\/\/\)/g, `](${up.replace(/\/$/, "")})`);
}

// Карта переименований страниц вики: старый путь (от корня репозитория) → новый.
// Qoder перегенерировал вики с новой структурой разделов, но в тексте страниц
// остались ссылки на прежние файлы — без карты они ведут в никуда.
// После каждой перегенерации вики карту нужно сверить и дополнить.
const PAGE_RENAMES = new Map([
  ["docs/wiki/appendices.md", "docs/wiki/deployment.md"],
  ["docs/wiki/art-pipeline.md", "docs/wiki/art-content-pipeline/index.md"],
  ["docs/wiki/authentication-identity.md", "docs/wiki/backend-service/auth-security-rate-limiting.md"],
  ["docs/wiki/build-deployment.md", "docs/wiki/deployment.md"],
  ["docs/wiki/client-application-architecture/client-boot-store-and-api.md", "docs/wiki/frontend-application/client-boot-and-platform.md"],
  ["docs/wiki/client-application-architecture/client-visual-layer-and-ui-system.md", "docs/wiki/frontend-application/client-visual-layer-phaser/index.md"],
  ["docs/wiki/client-application-architecture/index.md", "docs/wiki/frontend-application/index.md"],
  ["docs/wiki/configuration-reference.md", "docs/wiki/shared-library/shared-types-and-config.md"],
  ["docs/wiki/database-schema-design.md", "docs/wiki/data-model.md"],
  ["docs/wiki/developer-onboarding-troubleshooting.md", "docs/wiki/getting-started.md"],
  ["docs/wiki/faction-competitive-play/chipwars-season-lifecycle.md", "docs/wiki/gameplay-systems/factions-chip-war-season.md"],
  ["docs/wiki/faction-competitive-play/desant-token-bridge.md", "docs/wiki/gameplay-systems/desant-token-and-live-feed.md"],
  ["docs/wiki/faction-competitive-play/faction-pot-accounting.md", "docs/wiki/gameplay-systems/factions-chip-war-season.md"],
  ["docs/wiki/gameplay-systems/base-upgrades-drill-enhancers.md", "docs/wiki/gameplay-systems/economy-and-upgrades.md"],
  ["docs/wiki/gameplay-systems/commands-and-orders.md", "docs/wiki/simulation-engine/commands-submodule.md"],
  ["docs/wiki/gameplay-systems/tapping-and-quota-system.md", "docs/wiki/gameplay-systems/economy-and-upgrades.md"],
  ["docs/wiki/gameplay-systems/teleport-weapons-faction-economy.md", "docs/wiki/gameplay-systems/factions-chip-war-season.md"],
  ["docs/wiki/http-api-reference/http-api-auth.md", "docs/wiki/api-reference/api-auth.md"],
  ["docs/wiki/http-api-reference/http-api-common-conventions.md", "docs/wiki/api-reference/index.md"],
  ["docs/wiki/http-api-reference/http-api-desant.md", "docs/wiki/api-reference/api-desant.md"],
  ["docs/wiki/http-api-reference/http-api-faction-competition.md", "docs/wiki/api-reference/api-season-faction.md"],
  ["docs/wiki/megavein-special-events.md", "docs/wiki/simulation-engine/megavein-submodule.md"],
  ["docs/wiki/persistence-state-management.md", "docs/wiki/backend-service/persistence-schema-repository.md"],
  ["docs/wiki/rate-limiting-security.md", "docs/wiki/backend-service/auth-security-rate-limiting.md"],
  ["docs/wiki/shared-library-api/index.md", "docs/wiki/shared-library/index.md"],
  ["docs/wiki/shared-library-api/shared-sim-commands-megavein.md", "docs/wiki/shared-library/shared-sim-special-events.md"],
  ["docs/wiki/shared-library-api/shared-sim-enhancers.md", "docs/wiki/shared-library/shared-sim-enhancers-commands.md"],
  ["docs/wiki/shared-library-api/shared-sim-state-base-mining.md", "docs/wiki/shared-library/shared-sim-mining-base.md"],
  ["docs/wiki/shared-library-api/shared-types-and-rng.md", "docs/wiki/shared-library/shared-types-and-config.md"],
  ["docs/wiki/technology-stack.md", "docs/wiki/technology-stack/index.md"],
  ["docs/wiki/ui-presentation-layer/design-tokens-and-styling.md", "docs/wiki/design-tokens/index.md"],
  ["docs/wiki/ui-presentation-layer/dom-overlay-hud/index.md", "docs/wiki/frontend-application/client-hud-presentation-layer.md"],
  ["docs/wiki/ui-presentation-layer/phaser-visual-layer.md", "docs/wiki/frontend-application/client-visual-layer-phaser/index.md"],
  ["docs/wiki/websocket-interface.md", "docs/wiki/websocket-api.md"],
  // Ссыка мимо вики: Qoder потерял сегмент «wiki/» в пути.
  ["docs/persistence-state-management.md", "docs/wiki/backend-service/persistence-schema-repository.md"],
  // Запрос на спрайт астероида удалён вместе с самим спрайтом: тело теперь рисуется
  // процедурно, и страница генератора объясняет это вместо исчезнувшего файла.
  ["art/requests/asteroid.json", "docs/wiki/gameplay-systems/asteroid-generator.md"],
  // Генератор астероида и 2.5D-отрисовка вынесены в отдельные модули, а страницы вики
  // ещё ссылаются на прежние файлы.
  ["shared/src/asteroid.ts", "shared/src/asteroid/shape.ts"],
  ["shared/src/asteroid-nodes.ts", "shared/src/asteroid/nodes.ts"],
  ["apps/client/src/scenes/asteroidBody.ts", "apps/client/src/asteroid/body.ts"],
]);

// Ссылки на страницы вики: после перегенерации в тексте остались ссылки на прежние
// файлы. Qoder вдобавок пишет диапазон строк прямо в пути («файл.md:40-90») — это не
// часть пути, поэтому при переименовании диапазон отбрасываем.
function rewritePageLinks(content, pageFile, stats) {
  const pageDir = dirname(pageFile);
  return content.replace(/\]\(([^)\s]+)\)/g, (match, target) => {
    if (/^(https?:|mailto:|data:|#|file:|\/)/.test(target)) return match;
    const [rawPath, ...rest] = target.split("#");
    const anchor = rest.length ? `#${rest.join("#")}` : "";
    const file = rawPath.replace(/:\d+(-\d+)?$/, "");
    const from = relative(REPO_ROOT, resolve(REPO_ROOT, pageDir, file)).replace(/\\/g, "/");
    const renamed = PAGE_RENAMES.get(from);
    if (!renamed) return match;
    stats.renamed += 1;
    const to = relative(pageDir, renamed).replace(/\\/g, "/");
    return `](${to}${anchor})`;
  });
}

rmSync(join(REPO_ROOT, OUT_DIR), { recursive: true, force: true });
mkdirSync(join(REPO_ROOT, OUT_DIR), { recursive: true });

const flat = [];
const stats = { renamed: 0 };
function walk(page, depth) {
  const pageDir = dirname(page.file);
  const body = rewritePageLinks(rewrite(page.content, pageDir === "." ? "" : pageDir), page.file, stats);
  const title = page.meta.sectionName || page.title;
  const front = [
    "---",
    `title: ${JSON.stringify(title)}`,
    "source: qoder-repowiki",
    `slug: ${JSON.stringify(page.title)}`,
    `locale: ${part.locale}`,
    `branch: ${part.branch}`,
    `baseline_commit: ${part.baseline_commit}`,
    `generated_from_commit: ${sourceCommit}`,
    `parent: ${JSON.stringify(page.parent ? page.parent.title : "")}`,
    "---",
    "",
  ].join("\n");
  mkdirSync(dirname(join(REPO_ROOT, page.file)), { recursive: true });
  writeFileSync(join(REPO_ROOT, page.file), front + body, "utf8");
  flat.push({ title, file: page.file, rel: relative(join(REPO_ROOT, OUT_DIR), join(REPO_ROOT, page.file)).replace(/\\/g, "/"), depth });
  for (const c of page.children) walk(c, depth + 1);
}
for (const r of roots) walk(r, 0);

const toc = flat
  .map(
    (e) =>
      `${"  ".repeat(e.depth)}- [${e.title}](./${e.rel})` +
      (e.file.endsWith("index.md") ? " _(section overview)_" : ""),
  )
  .join("\n");

writeFileSync(
  join(REPO_ROOT, OUT_DIR, "README.md"),
  `# Novus-9 Repo Wiki

Generated with the Qoder Repo Wiki and exported into the repository so any agent can read
it without Qoder. Start with [Getting Started](./getting-started.md).

Baseline commit: \`${part.baseline_commit}\` · generated from \`${sourceCommit || "unknown"}\`

## Pages

${toc}

## Refreshing this copy

The wiki lives in Qoder app data under
\`~/.qoder/qoder-knowledge/knowledge-novus9-*/wiki/wiki.v1.db\`. After regenerating it in the
Qoder UI, re-export with:

\`\`\`bash
node scripts/export-repowiki.mjs
\`\`\`

Pass \`--db <path>\` when the database is elsewhere. Pages are overwritten wholesale, so prefer
editing \`README.md\`, \`DESIGN.md\` or the wiki in Qoder over hand-editing these exports.
`,
  "utf8",
);

// Проверка экспорта: относительные ссылки, которые никуда не ведут.
const broken = [];
for (const entry of [...flat, { file: `${OUT_DIR}/README.md`, rel: "README.md" }]) {
  const text = readFileSync(join(REPO_ROOT, entry.file), "utf8");
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1];
    if (/^(https?:|mailto:|data:|#|file:|\/)/.test(target)) continue;
    const [rawPath] = target.split("#");
    const file = rawPath.replace(/:\d+(-\d+)?$/, "");
    if (!file) continue;
    const abs = resolve(REPO_ROOT, dirname(entry.file), file);
    if (!existsSync(abs)) broken.push(`${entry.rel} -> ${target}`);
  }
}

const bytes = flat.reduce((a, e) => a + statSync(join(REPO_ROOT, e.file)).size, 0);
console.log(`db:    ${dbPath}`);
console.log(`pages: ${flat.length} -> ${OUT_DIR} (${(bytes / 1024).toFixed(0)} KiB)`);
console.log(`links: renamed ${stats.renamed}, broken ${broken.length}`);
for (const b of broken.slice(0, 20)) console.log(`  broken: ${b}`);
