---
title: "Current Experiment (React + Tailwind)"
source: qoder-repowiki
slug: "ui-prototype-current"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "ui-prototypes"
---
# Current Experiment (React + Tailwind)

<cite>
**Referenced Files in This Document**
- [README.md](../../../ui-prototype-current/README.md)
- [package.json](../../../ui-prototype-current/package.json)
- [src/App.jsx](../../../ui-prototype-current/src/App.jsx)
- [src/main.jsx](../../../ui-prototype-current/src/main.jsx)
- [src/index.css](../../../ui-prototype-current/src/index.css)
- [index.html](../../../ui-prototype-current/index.html)
- [vite.config.js](../../../ui-prototype-current/vite.config.js)
- [tailwind.config.js](../../../ui-prototype-current/tailwind.config.js)
- [postcss.config.js](../../../ui-prototype-current/postcss.config.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)

## Introduction

`ui-prototype-current` is a minimal experimental clone of Novus-9’s main client interface styled as a Sci-Fi Terminal. It uses React 18 and Tailwind CSS 3 with `lucide-react`, but intentionally has no server or backend dependency. Demo game state, upgrades, onboarding, toasts, contracts, and the chip-war timer all run locally inside the browser.

The prototype differs from the earlier static test client. That older client lives only in git history and in `deliverables/last/prototype`; it included a live simulation (`sim.js`) and a Canvas scene. `ui-prototype-current` draws the asteroid and base with DOM/SVG elements instead. Upgrades and rewards are applied immediately, not through a separate frame-driven simulation.

This document explains installation, local development, production build, the JSX screens, mounting, styling configuration, screenshot artifacts, and the caveat that Windows static servers can mis-MIME `.js` files so ES modules fail to load unless previewed through the provided npm script.

## Project Structure

The project is a small self-contained Vite application whose entry is documented by its own README:

```mermaid
graph TB
  HTML["index.html<br/>root container and module script tag"]
  MAIN["src/main.jsx<br/>createRoot mount"]
  APP["src/App.jsx<br/>designer entry and seven screens"]
  CSS["src/index.css<br/>Tailwind directives and scrollbar hiding"]
  VITE["vite.config.js<br/>server, preview, base path"]
  TAILWIND["tailwind.config.js<br/>content paths"]
  POSTCSS["postcss.config.js<br/>Tailwind + Autoprefixer"]
  PACKAGE["package.json<br/>scripts and dependencies"]
  SCREENSHOTS["screenshots/<br/>headless PNGs 390×844 @2x"]

  HTML --> MAIN
  MAIN --> APP
  MAIN --> CSS
  VITE --> MAIN
  TAILWIND --> CSS
  POSTCSS --> CSS
  PACKAGE --> VITE
  PACKAGE --> APP
  PACKAGE --> SCREENSHOTS
```

| File | Purpose |
| --- | --- |
| `index.html` | Shell with `lang="ru"`, constrained viewport, `theme-color`, inline SVG favicon, `<div id="root">`, and `<script type="module" src="/src/main.jsx">`. |
| `src/main.jsx` | Imports styles and App, then mounts App into the `#root` element using React 18’s `createRoot` inside `StrictMode`. |
| `src/App.jsx` | Designer JSX entry point; contains demo data, screen navigation, onboarding, game screens, upgrade logic, toasts, and chip-war timer. |
| `src/index.css` | Loads Tailwind base, components, and utilities, then hides scrollbars while keeping wheel, swipe, and keyboard scrolling active. |
| `vite.config.js` | Uses `@vitejs/plugin-react`, sets relative `base`, binds the dev server to `127.0.0.1` on port `8765`, and mirrors those settings for preview. |
| `tailwind.config.js` | Scans `./index.html` and `./src/**/*.{js,jsx}` for utility classes and extends the theme. |
| `postcss.config.js` | Runs Tailwind and Autoprefixer during Vite processing. |
| `package.json` | Declares `dev`, `build`, and `preview` scripts and installs React 18, React DOM, `lucide-react`, Vite 5, Tailwind CSS 3, PostCSS, and Autoprefixer. |
| `screenshots/` | Headless-captured PNG previews at `390 × 844 @2x` plus a desktop view for review. |

**Section sources**
- [index.html:1-14](../../../ui-prototype-current/index.html#L1-L14)
- [src/main.jsx:1-10](../../../ui-prototype-current/src/main.jsx#L1-L10)
- [src/index.css:1-12](../../../ui-prototype-current/src/index.css#L1-L12)
- [vite.config.js:1-9](../../../ui-prototype-current/vite.config.js#L1-L9)
- [tailwind.config.js:1-6](../../../ui-prototype-current/tailwind.config.js#L1-L6)
- [postcss.config.js:1-6](../../../ui-prototype-current/postcss.config.js#L1-L6)
- [package.json:1-23](../../../ui-prototype-current/package.json#L1-L23)
- [README.md:9-31](../../../ui-prototype-current/README.md#L9-L31)

## Core Components

### Installation and local development

Install dependencies and start the developer server:

1. Run `npm install` inside `ui-prototype-current`.
2. Run `npm run dev`.
3. Open `http://127.0.0.1:8765/`.

Vite reads `vite.config.js` and starts its own HTTP server on `127.0.0.1` port `8765` with `strictPort: true`. The package is marked `"type": "module"`, so `import …` syntax works directly without extra bundler configuration.

**Section sources**
- [README.md:9-18](../../../ui-prototype-current/README.md#L9-L18)
- [package.json:5-10](../../../ui-prototype-current/package.json#L5-L10)
- [vite.config.js:4-9](../../../ui-prototype-current/vite.config.js#L4-L9)

### Production build and the Windows static-server caveat

Run `npm run build` to generate static output into `dist/`. Preview it through `npm run preview`, which uses Vite’s built-in preview server and serves JavaScript correctly.

Avoid opening the produced `dist/` folder by double-clicking a file or serving it with naive tools such as Python’s `python -m http.server` on Windows. On Windows that server sends `.js` files with `text/plain` instead of `text/javascript`, so browsers reject the ES module import chain and scripts fail to load. Prefer:

- `npm run preview`
- A development or deployment server configured for correct MIME types
- Any static-hosting service where `application/javascript` or `text/javascript` is served for `.js`

This caveat applies specifically to statically deployed branches such as `ui-prototype-current`. The older static client referenced in `deliverables/last/prototype` is a separate artifact kept in git history and in the deliverables directory.

**Section sources**
- [README.md:16-18](../../../ui-prototype-current/README.md#L16-L18)
- [package.json:5-9](../../../ui-prototype-current/package.json#L5-L9)

### Entry points and mounting flow

```mermaid
sequenceDiagram
  participant Browser as "Browser"
  participant HTML as "index.html"
  participant Vite as "Vite dev/server"
  participant Main as "src/main.jsx"
  participant React as "createRoot"
  participant App as "src/App.jsx"

  Browser->>HTML: "Load page"
  HTML->>Vite: "Request /src/main.jsx as module"
  Vite-->>HTML: "Transpiled module bundle"
  HTML->>Main: "Execute module"
  Main->>Main: "Import App and index.css"
  Main->>React: "createRoot(#root)"
  React-->>Main: "Root instance"
  Main->>App: "Render <App /> inside StrictMode"
  App->>Browser: "Draw seven-screen terminal interface"
```

**Diagram sources**
- [index.html:1-14](../../../ui-prototype-current/index.html#L1-L14)
- [src/main.jsx:1-10](../../../ui-prototype-current/src/main.jsx#L1-L10)

`index.html` declares `lang="ru"`, disables zoom, sets `theme-color`, embeds a small inline SVG favicon, creates the root div, and imports `main.jsx` as an ES module. `main.jsx` does four things: import global CSS, import `App`, create a React 18 root attached to `document.getElementById('root')`, and render App under `StrictMode`. Nothing else is needed for basic mounting.

**Section sources**
- [index.html:1-14](../../../ui-prototype-current/index.html#L1-L14)
- [src/main.jsx:1-10](../../../ui-prototype-current/src/main.jsx#L1-L10)

## Architecture Overview

At runtime the app is a single-page React component tree. No networking code is part of this experiment. Game state is held in local `useState`, `useEffect`, `useMemo`, and `useCallback` hooks inside `App.jsx`. Screens are shown and hidden by component state rather than by a router.

```mermaid
graph TB
  subgraph "Page shell"
    HTML["index.html"]
    ROOT["document.getElementById('root')"]
  end

  subgraph "Mount layer"
    MAIN["src/main.jsx"]
    CSS["src/index.css"]
  end

  subgraph "Application"
    APP["src/App.jsx"]
    STATE["Local React state<br/>faction, drill, ore stock, quotas,<br/>contracts, timers"]
    SCREENS["Onboarding, Mine, Base 2.5D/Map/Automation,<br/>Drill, Comms, Profile, Landing"]
    UI["Chip-war timer, toasts, upgrade buttons, quota panels"]
  end

  HTML --> MAIN
  MAIN --> ROOT
  MAIN --> CSS
  MAIN --> APP
  APP --> STATE
  APP --> SCREENS
  SCREENS --> UI
```

**Diagram sources**
- [index.html:1-14](../../../ui-prototype-current/index.html#L1-L14)
- [src/main.jsx:1-10](../../../ui-prototype-current/src/main.jsx#L1-L10)
- [src/index.css:1-12](../../../ui-prototype-current/src/index.css#L1-L12)
- [src/App.jsx:1-40](../../../ui-prototype-current/src/App.jsx#L1-L40)

There is no `sim.js` and no Canvas rendering pipeline in this branch. Visual assets such as the asteroid, veins, base, and overlay graphics use DOM and SVG. Upgrade actions mutate local demo state and update the displayed numbers or availability instantly.

**Section sources**
- [README.md:20-40](../../../ui-prototype-current/README.md#L20-L40)
- [src/App.jsx:1-40](../../../ui-prototype-current/src/App.jsx#L1-L40)

## Detailed Component Analysis

### src/App.jsx: designer entrypoint and screen layout

`App.jsx` is described by the project readme as the JSX supplied by the design deliverable. Compared with the wrapped mockup version it removes:

- The outer background shell
- The desktop mode switcher
- The phone-frame wrapper
- The fake Telegram header

It moves the initial route to onboarding, after which confirming a faction opens the Mine screen. It renders seven screens: **Onboarding**, **Mine**, **Base 2.5D / Automation / Map**, **Drill**, **Comms**, **Profile**, and **Landing**. The visible layout is restricted to a portrait column with `max-width: calc(100dvh * 9 / 16)`, centered, with scrollbars hidden and no mock device frame.

Icons come from `lucide-react` and label the HUD and screen actions. Those imports remain part of the demo UI and confirm that the prototype depends only on presentational icons rather than remote game assets.

```mermaid
flowchart TD
  Start(["App loads"]) --> Faction["Choose faction in Onboarding"]
  Faction --> Mine["Open Mine screen"]
  Mine --> ViewBase["Open Base 2.5D / Automation / Map tabs"]
  ViewBase --> Drill["Open Drill screen"]
  Drill --> Comms["Open Comms screen"]
  Comms --> Profile["Open Profile screen"]
  Profile --> Landing["Open Landing screen"]
  Landing --> Mine

  Start --> Timer["Chip-war countdown updates"]
  Start --> Toast["Toasts appear after actions"]
```

**Diagram sources**
- [README.md:20-31](../../../ui-prototype-current/README.md#L20-L31)
- [src/App.jsx:1-40](../../../ui-prototype-current/src/App.jsx#L1-L40)

Demo constants define three factions — `crystal`, `vortex`, and `shadow` — each with name, tagline, accent color, stats, and three weapons. Ore metadata tracks red, blue, green, black, and rare ores. Enhancer metadata defines might, precision, flow, and resonance effects. Structure metadata defines storage, reactor, comm station, teleport station, processor station, and radar levels up to their per-structure limits. Vein spots map six surface coordinates and an initial factory builds pilot name, faction, drill level, energy, storage maximum, contribution, deposited resources, daily yield, automation flags, structure levels, quota targets, stocked ore bundles, vein definitions, enhancers, contracts, and streak.

Screen navigation replaces routing with conditional rendering based on state. Each interactive action updates that state directly. Because there is no external simulator, cost checks and reward grants operate against the current local state object. Contracts track progress toward a target and can be claimed when reached; enhancing and structure costs reference structured cost objects. All behaviors are implemented locally and never dispatch to any API endpoint.

| Screen area | Observed role in the prototype |
| --- | --- |
| Onboarding | Starts the experience; asks for pilot identity and faction selection before unlocking the next screen. |
| Mine | Shows veined asteroid visuals drawn with DOM/SVG, tap/demolish interactions, and ore collection feedback. |
| Base | Combines 2.5D visuals, automation toggles, and map-like vein controls into one tab group. |
| Drill | Controls mining speed and drill-related resources or stats. |
| Comms | Communicates orders, radar, and command-slot related display. |
| Profile | Shows pilot information, faction, stats, and progress markers. |
| Landing | Represents the terminal-style landing view behind other screens. |

**Section sources**
- [README.md:20-31](../../../ui-prototype-current/README.md#L20-L31)
- [src/App.jsx:1-40](../../../ui-prototype-current/src/App.jsx#L1-L40)
- [src/App.jsx:19-180](../../../ui-prototype-current/src/App.jsx#L19-L180)
- [src/App.jsx:180-300](../../../ui-prototype-current/src/App.jsx#L180-L300)

### Mounting component: src/main.jsx

`src/main.jsx` is intentionally small and performs exactly five steps:

1. Import React.
2. Import `createRoot` from `react-dom/client`.
3. Import global styles.
4. Import `App`.
5. Create a React 18 root attached to `document.getElementById('root')` and render App inside `React.StrictMode`.

No lazy initialization, authentication check, environment flag, or network call is performed before rendering. This matches the prototype’s goal of demonstrating UI and state behavior without server coupling.

**Section sources**
- [src/main.jsx:1-10](../../../ui-prototype-current/src/main.jsx#L1-L10)

### Styling component: src/index.css

`src/index.css` performs two jobs:

- It injects Tailwind’s base, components, and utilities layers in that order.
- It suppresses scrollbars on all elements while allowing wheel, swipe, and keyboard scrolling to remain functional.

This supports the mobile-terminal look, where only the portrait column should be visible and native OS scrollbars must not break the terminal aesthetic.

```mermaid
flowchart TD
  CSS["@tailwind base<br/>@tailwind components<br/>@tailwind utilities"] --> Styles["Computed browser styles"]
  Hiding[".scrollbar-width,<br/>-ms-overflow-style,<br/>::-webkit-scrollbar"] --> Hidden["Scrollbars visually hidden"]
  Styles --> Render["Component render"]
  Hidden --> Render
```

**Diagram sources**
- [src/index.css:1-12](../../../ui-prototype-current/src/index.css#L1-L12)

**Section sources**
- [src/index.css:1-12](../../../ui-prototype-current/src/index.css#L1-L12)

### HTML shell: index.html

The shell is deliberately minimal:

| Element | Responsibility |
| --- | --- |
| `<html lang="ru">` | Sets Russian language metadata. |
| `<meta charset="utf-8">` | Enables UTF-8 content. |
| `<meta name="viewport"...>` | Constrains width, scale, and disables user scaling. |
| `<meta name="theme-color" content="#0C131D">` | Supplies a dark terminal theme hint. |
| Inline SVG icon | Provides a compact favicon without a separate image request. |
| `<div id="root">` | Container used by `main.jsx`. |
| `<script type="module" src="/src/main.jsx">` | Starts the React application as an ES module. |

Because the script tag uses `type="module"` and Vite handles the module graph, the browser receives the transpiled bundle rather than raw JSX.

**Section sources**
- [index.html:1-14](../../../ui-prototype-current/index.html#L1-L14)

### Build configuration

| File | Role |
| --- | --- |
| `vite.config.js` | Configures `@vitejs/plugin-react`, sets `base: './'` for relative resource resolution, binds the dev server to `host: '127.0.0.1', port: 8765, strictPort: true`, and mirrors the host/port/strict-port rules for preview. |
| `tailwind.config.js` | Scans `./index.html` and every `js`/`jsx` file under `./src` for class usage; extends the default theme with empty extensions. |
| `postcss.config.js` | Chains Tailwind and Autoprefixer so generated CSS includes vendor prefixes. |

```mermaid
flowchart LR
  Source["src/**/*.{js,jsx}"]
  TailwindCfg["tailwind.config.js"]
  PostCSS["postcss.config.js"]
  Tailwind["Tailwind CSS"]
  AutoPrefixer["Autoprefixer"]
  Output["Final CSS injected by Vite"]

  Source --> TailwindCfg
  TailwindCfg --> Tailwind
  Tailwind --> PostCSS
  PostCSS --> AutoPrefixer
  AutoPrefixer --> Output
```

**Diagram sources**
- [tailwind.config.js:1-6](../../../ui-prototype-current/tailwind.config.js#L1-L6)
- [postcss.config.js:1-6](../../../ui-prototype-current/postcss.config.js#L1-L6)
- [vite.config.js:1-9](../../../ui-prototype-current/vite.config.js#L1-L9)

**Section sources**
- [vite.config.js:1-9](../../../ui-prototype-current/vite.config.js#L1-L9)
- [tailwind.config.js:1-6](../../../ui-prototype-current/tailwind.config.js#L1-L6)
- [postcss.config.js:1-6](../../../ui-prototype-current/postcss.config.js#L1-L6)

### Screenshot artifacts

The `screenshots/` directory holds headless-captured images used to review the terminal-style interface. By design they include:

- Portrait previews matching the prototype’s 9:16 aspect ratio.
- Pixel dimensions of `390 × 844 @2x`.
- A desktop view capture so reviewers can verify centering and max-width behavior outside portrait constraints.

These screenshots document what the compiled prototype renders without requiring manual browser interaction during approval.

**Section sources**
- [README.md:29-31](../../../ui-prototype-current/README.md#L29-L31)

## Dependency Analysis

The prototype is intentionally narrow.

```mermaid
graph LR
  Package["package.json"]
  Vite["vite.config.js"]
  Tailwind["tailwind.config.js"]
  PostCSS["postcss.config.js"]
  React["react / react-dom"]
  Icons["lucide-react"]
  App["src/App.jsx"]
  Main["src/main.jsx"]
  CSS["src/index.css"]

  Package --> Vite
  Package --> React
  Package --> Icons
  Vite --> Main
  Tailwind --> CSS
  PostCSS --> CSS
  Main --> App
  Main --> CSS
  App --> React
  App --> Icons
```

**Diagram sources**
- [package.json:1-23](../../../ui-prototype-current/package.json#L1-L23)
- [vite.config.js:1-9](../../../ui-prototype-current/vite.config.js#L1-L9)
- [tailwind.config.js:1-6](../../../ui-prototype-current/tailwind.config.js#L1-L6)
- [postcss.config.js:1-6](../../../ui-prototype-current/postcss.config.js#L1-L6)
- [src/main.jsx:1-10](../../../ui-prototype-current/src/main.jsx#L1-L10)
- [src/App.jsx:1-40](../../../ui-prototype-current/src/App.jsx#L1-L40)

### Direct runtime dependencies

| Dependency | Version scope | Reason |
| --- | --- | --- |
| `react` | `^18.3.1` | Component model and hooks. |
| `react-dom` | `^18.3.1` | `createRoot` and DOM rendering. |
| `lucide-react` | `^0.460.0` | Inline vector icons used by the HUD and screen actions. |

### Development-only dependencies

| Dependency | Version scope | Reason |
| --- | --- | --- |
| `vite` | `^5.4.11` | Dev server, preview server, and module bundling. |
| `@vitejs/plugin-react` | `^4.3.4` | JSX and React Fast Refresh support. |
| `tailwindcss` | `^3.4.17` | Utility-first CSS generation. |
| `postcss` | `^8.4.49` | Pipeline consumed by Tailwind. |
| `autoprefixer` | `^10.4.20` | Vendor-prefix generation. |

### External integration caveats

- No backend calls are present in the experiment’s documented surface.
- Fonts `Exo 2` and `Inter` are loaded within `App.jsx` via Google Fonts; offline fallbacks fall back to system fonts.
- Network failures cannot occur because no fetch, WebSocket, or API code is part of the analyzed files.
- Static hosting requires correct JavaScript MIME types, especially on Windows servers.
- A verification helper exists at the repository root (`node .tools/verify-jsx.mjs`) to scan Tailwind utilities, fonts, screens, and console output.

**Section sources**
- [package.json:10-22](../../../ui-prototype-current/package.json#L10-L22)
- [README.md:30-31](../../../ui-prototype-current/README.md#L30-L31)

## Performance Considerations

The current prototype prioritizes clarity over optimization. Useful considerations when extending it are:

1. **Avoid large per-frame recalculations.** Live animation belongs in a dedicated loop or WebGL/Canvas layer if a real-time simulation is added later. The current prototype uses direct DOM/SVG and immediate state mutations.
2. **Keep `App`’s component tree shallow enough for local demo state.** With local state, every re-render touches the whole component tree, so avoid attaching expensive listeners or heavy effects to top-level callbacks.
3. **Prefer derived state with `useMemo`.** Costs, quotas, remaining taps, and enhanced multipliers can be memoized when input collections grow.
4. **Limit unnecessary re-renders in toasts and timers.** Timers should trigger focused state updates rather than full-screen recalculation.
5. **Do not load unused Tailwind utilities.** Keep `tailwind.config.js` `content` globs scoped precisely if the project grows beyond `src/**/*.{js,jsx}` and `index.html`.
6. **Watch `dist/` size.** Adding many icons, assets, or inline strings increases the bundled output even for a small prototype.
7. **Verify production MIME types early.** Revisit the Windows caveat before distributing a raw zip of `dist/`.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### npm commands do not resolve modules

**Symptoms:** `npm install` fails or `npm run dev` reports missing `react` or `lucide-react`.

**Cause:** Dependencies were never installed, were locked out by a different Node major version, or `node_modules` is stale.

**Action:**
1. Delete existing lock/state files carefully.
2. Ensure the working directory is `ui-prototype-current`.
3. Run `npm install`.
4. Run `npm run dev` again.

**Section sources**
- [package.json:1-23](../../../ui-prototype-current/package.json#L1-L23)

### Port 8765 is already in use

**Symptoms:** `npm run dev` starts another process or refuses to bind.

**Cause:** Another Vite instance, a previous dev server, or another app is still listening on `127.0.0.1:8765`.

**Action:** Close the other terminal, kill the old node process, or adjust `vite.config.js` to a different port. The config explicitly sets `strictPort: true`, so Vite will not silently hop ports.

**Section sources**
- [vite.config.js:4-9](../../../ui-prototype-current/vite.config.js#L4-L9)

### JS files show `text/plain` in a static deployment

**Symptoms:** The page loads but console errors mention loading JavaScript modules as text or ES module syntax errors originating from the server response.

**Cause:** A naive static server such as Python’s `python -m http.server` on Windows sends `.js` as `text/plain`. Browsers then refuse to evaluate the imported module chain.

**Action:** Use `npm run preview`, a correctly configured web server, or a hosting platform that returns `application/javascript` or `text/javascript` for `.js`. Do not rely on double-clicking `dist/index.html` on Windows.

**Section sources**
- [README.md:16-18](../../../ui-prototype-current/README.md#L16-L18)

### Build produces nothing under dist

**Symptoms:** Running `npm run build` exits without writing expected output.

**Cause:** Wrong working directory or missing `index.html` entry.

**Action:** Confirm that `npm run build` runs inside `ui-prototype-current`, where `vite.config.js` and `index.html` live. Vite requires the HTML entry to determine the app root and public base path.

**Section sources**
- [vite.config.js:1-9](../../../ui-prototype-current/vite.config.js#L1-L9)
- [index.html:1-14](../../../ui-prototype-current/index.html#L1-L14)

### Tailwind classes do not compile

**Symptoms:** UI has no spacing, colors, or layout classes despite being written in JSX.

**Cause:** Tailwind scanning configuration or PostCSS chain is broken.

**Action:** Confirm that `tailwind.config.js` scans `./index.html` and `./src/**/*.{js,jsx}`, that `postcss.config.js` lists both `tailwindcss` and `autoprefixer`, and that `src/index.css` begins with the three Tailwind directives.

**Section sources**
- [tailwind.config.js:1-6](../../../ui-prototype-current/tailwind.config.js#L1-L6)
- [postcss.config.js:1-6](../../../ui-prototype-current/postcss.config.js#L1-L6)
- [src/index.css:1-4](../../../ui-prototype-current/src/index.css#L1-L4)

### Font icons or fonts look wrong offline

**Symptoms:** Text-based font fallbacks appear or Google Fonts do not load.

**Cause:** The prototype loads `Exo 2` and `Inter` via Google Fonts from `App.jsx`; offline contexts cannot reach that domain.

**Action:** Treat system fonts as fallback behavior. To fully localize fonts, copy the intended fonts into the project and replace the online import with a local stylesheet link.

**Section sources**
- [README.md:22-28](../../../ui-prototype-current/README.md#L22-L28)

## Conclusion

`ui-prototype-current` is a purpose-built UI experiment rather than a full playable client. It demonstrates the Novus-9 Sci-Fi Terminal aesthetic, seven interactive screens, demo state, toast feedback, and the chip-war timer using only React 18, Tailwind CSS 3, and lucide-react.

Its most important operational boundaries are:

- Install with `npm install`, develop on `http://127.0.0.1:8765/`, and preview `dist/` with `npm run preview`.
- Remember that Windows static servers can mis-MIME `text/javascript` requests, breaking ES modules.
- Recognize that there is no live simulation, `sim.js`, or Canvas scene; visuals are DOM/SVG and rewards apply immediately.
- Treat the prototype as a presentation layer: the real server, simulated sandbox, persistence, and production gameplay logic belong elsewhere.
- Record reviewed output in the `screenshots/` directory as headless `390 × 844 @2x` PNGs, including a desktop view for non-portrait validation.

[No sources needed since this section summarizes without analyzing specific files]