## What System / Approach Is Used

Novus-9 has **two independent frontend style systems** that both follow the same conceptual pattern — explicit CSS custom properties (design tokens) plus a small hand-authored component class layer — implemented on top of Phaser/JS: the frozen `deliverables/` prototypes and the live production client under `apps/client/`, plus two separate UI prototypes under `ui-prototype/` and `ui-prototype-current/`.

1. **Production client (`apps/client`)** — A single source-of-truth stylesheet at `apps/client/src/styles.css` (~1038 lines) defines every color, spacing, font, motion and geometry value as `:root` CSS variables. Component styles are written against these variables using flat class names with a BEM-like modifier convention (`c-panel`, `.c-btn--primary`, `.c-chip--teal`, `.drill-ready`). The visual identity is described in comments as the **「Sci-Fi Терминал」** (Obsidian background, steel surfaces, tactical cyan, cyber-gold) sourced from `deliverables/last/prototype/css/components.css`, which is explicitly re-imported into production (see comment in `styles.css` lines 1–6).
2. **Lantern Order prototype (`ui-prototype/`)** — A self-contained HTML/CSS/JS prototype whose design tokens live in `ui-prototype/css/tokens.css` (172 lines), declaring fonts (SUIT + Chakra Petch, SIL OFL licensed), a fixed `844 × 390` stage viewport, brand/surface/line/status palettes, type scale, spacing, motion curves, glow and texture values, plus a `prefers-reduced-motion` override. Shell chrome sits in `shell.css`, component primitives in `components.css`; screen layouts are per-file (`a1-main-menu.css`, `a4-map.css`, etc.).
3. **React Tailwind prototype (`ui-prototype-current/`)** — A separate Vite+React 18 project that pulls in Tailwind via an almost-empty `tailwind.config.js` (only `content: ['./index.html', './src/**/*.{js,jsx}']` and an empty `theme.extend`). It does not participate in the Novus-9 runtime; it is a speculative/theming experiment alongside the prototype.

## Key Files and Packages

- `apps/client/src/styles.css` — the authoritative client theme: `:root` token map + all component rules (`c-panel`, `.hud-top`, `.card`, `.toast[data-kind]`, `.bar`, `.chip`, `.nav`, tabs, toasts, HUD layout). Font loading (`fonts.css`) supplies Inter/Tektur via `@font-face`.
- `apps/client/package.json` and `vite.config.ts` — no CSS framework dependency; Vite serves the raw `.css`. Tests assert palette parity (`test/design-system.test.ts` asserts equality between `shared/src/palette.ts` hexes and the CSS variables).
- `ui-prototype/css/tokens.css` — Lantern Order design tokens (colors, typography, spacing, motion, glows).
- `ui-prototype/css/shell.css` — page shell chrome (switcher, brand bar) consumed only by the prototype runner, not by game screens.
- `ui-prototype/current tailwind.config.js` — standalone Tailwind config for the React mock-up; the theme extension is deliberately blank.
- `docs/wiki/ui-presentation-layer/design-tokens-and-styling.md` — the canonical documentation mapping `{colors.*}`, `{typography.*}`, `{spacing.*}`, `{rounded.*}`, and `{components.*}` frontmatter tokens onto the exact CSS consumers in `styles.css` (and notes where values remain hard-coded or unused).

## Architecture and Conventions

### Token-first variable map
All visual dimensions flow through `:root` custom properties. The production palette declares surface/background (`--bg`, `--panel`, `--panel-glass`, `--panel-hud`), line tiers (`--line`, `--line-soft`, `--line-mid`, `--line-strong`, `--line-inner`, `--line-neutral`), ink (`--text`, `--dim`, `--why`), state colors (`--red`, `--success` / `--success-surface` / `--success-ink`, `--warn`, `--danger` / `--danger-surface` / `--danger-border` / `--danger-ink`), ore level rings (`--lvl-1`…`--lvl-5`), terminal accent family (`--accent`, `--accent-cyan-*`, `--accent-gold*`, `--accent-purple*`), geometric tokens (`--edge`, `--tap`, `--radius-*`), font families and sizes, spacing steps `--sp-1..--sp-6`, and motion (`--ease`, `--dur-fast/--dur/--dur-slow`).

### Derive, never introduce literals
The `styles.css` header documents a strict rule: new colours must be added in `shared/src/palette.ts` first, and `apps/client/test/design-system.test.ts` enforces that the CSS hexes equal the shared constants. At the same time, several hexes are kept as local hard-codes precisely where the design reference records their location (e.g. letterbox fill `#05070d`, specific tooltip/dimmed tones). Opacity-derived tints are built through `color-mix(in srgb, var(--accent-n), %)` rather than new colour variables — so the gloss rules (`--glow-cyan/gold/purple`, `--dot-grid`, `--bg-circuit` SVG) stay derivative of the palette.

### Component class layer
Component markup lives in TS modules under `apps/client/src/ui/` (`hud.ts`, `screens.ts`, `nav.ts`, `tabs.ts`, `toast.ts`) and uses flat/BEM-ish class names (`c-panel`, `.c-panel--hud`, `.c-btn`, `.c-btn--primary`, `.c-btn--gold`, `.c-btn--dark`, `.c-btn--block`, `.c-chip`, `.c-chip--teal`, `.drill-ready`, `.hint`, `.setting`). Modifier suffixes encode state (`--primary`, `--gold`, `--dark`, `--block`, `--hud`) rather than nesting. There is no CSS-in-JS, Sass, PostCSS pipeline (except the bare `postcss.config.js` in the Tailwind mock-up), or utility library in the client build — plain `.css`.

### Accessibility and touch constraints encoded in the token file
`ui-prototype/css/tokens.css` states four explicit rules that the prototype enforces:
- nothing but the token file declares a colour, size or duration;
- load-bearing text is ≥ 13 px (`--fs-body`);
- 8–9 px text is decorative micro-labelling only;
- every tappable element is at least 44 × 44 px (`--tap`).
The production side mirrors this through `--tap: 44px`, `--fs-body: 13px`, a `:focus-visible` ring on focusable controls, and `-webkit-tap-highlight-color: transparent` / `user-select: none` on the app root.

### Depth without shadows
Shadows are avoided in favour of three techniques documented in `docs/wiki/ui-presentation-layer/design-tokens-and-styling.md`: semi-transparent overlays (`0.9`, `0.92`, `0.86` scims), a consistent 1px `--line` border across surfaces/navigation seam, and explicit `z-index` layers (`#ui` at z-index 1, toast at z-index 5). Glow effects replace `box-shadow` for colored depth; the docs note that `box-shadow`/`filter`/`backdrop-filter` are not defined in the stylesheet.

### Typography discipline
UI text uses `'Inter'`, system stack; display headings use Tektur + Inter. Monospace is restricted to the desant-token `<textarea>` and canvas overlay labels rendered by `MineScene`. Numeric columns apply `font-variant-numeric: tabular-nums` + `white-space: nowrap` so timer updates do not wrap the HUD row.

## Conventions and Constraints Observed

- **Single CSS source for the client theme.** All production styling is in `apps/client/src/styles.css`; there is no per-component stylesheet or CSS module import chain in the client.
- **Tokens declared once, consumed everywhere.** `ui-prototype/css/tokens.css` declares the rule that "nothing but the token file declares a colour, size or duration". Production follows the same principle, deriving tints via `color-mix` and keeping hex literals only where the design document pins them.
- **New colours flow through `shared/src/palette.ts` and the parity test.** `apps/client/test/design-system.test.ts` asserts equality between the shared palette constants and the CSS variables, making that path effectively enforced.
- **Touch target minimum 44×44 px.** Declared as `--tap: 44px` in both the prototype token set and the client, and documented as a token-level invariant.
- **No drop shadows.** Depth comes from opacity scims, 1px borders, `z-index`, and `color-mix` glow — documented in the wiki style guide.
- **Token ↔ class mapping is audited.** `docs/wiki/ui-presentation-layer/design-tokens-and-styling.md` maintains a table linking frontmatter `{components.chip}`, `{components.progress-bar}`, `{components.toast}`, `{components.level-badge}`, etc., to their exact CSS selectors, noting which tokens remain unconnected (`{colors.ore-red/blue/green/black}`, `{colors.success}`).
- **Screens are isolated files, not nested styles.** In the prototype each screen contributes its own `.css` (e.g. `a2-hud.css`, `b1-shop.css`, `d1-friends.css`) co-located with its `.js`, keeping screen composition out of the shared components layer.