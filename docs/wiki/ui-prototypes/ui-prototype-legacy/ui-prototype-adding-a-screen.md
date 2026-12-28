---
title: "Adding a New Screen"
source: qoder-repowiki
slug: "ui-prototype-adding-a-screen"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "ui-prototype-legacy"
---
# Adding a New Screen

<cite>
**Referenced Files in This Document**
- [README.md](../../../../ui-prototype/README.md)
- [core.js](../../../../ui-prototype/js/core.js)
- [shell.js](../../../../ui-prototype/js/shell.js)
- [components.js](../../../../ui-prototype/js/components.js)
- [index.js](../../../../ui-prototype/screens/core/index.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Three-step workflow](#three-step-workflow)
3. [Screen contract and the role of `root`](#screen-contract-and-the-role-of-root)
4. [Load-on-demand lifecycle](#load-on-demand-lifecycle)
5. [Error handling and visible frames](#error-handling-and-visible-frames)
6. [Cleanup, triggers and accessibility](#cleanup-triggers-and-accessibility)
7. [Checklist for every new screen](#checklist-for-every-new-screen)
8. [Note about shared state](#note-about-shared-state)

## Introduction
This guide explains how to add a new screen to an existing group without editing the shell or any cross-cutting file. A prototype screen is defined in three steps inside its own group folder: create the script, create the stylesheet under the same lower-case hyphenated name, and set `file` on the screen entry in the group index. The working reference pattern lives in the README's "Add a screen" section and mirrors the main menu implementation under `screens/core/a1-main-menu.js` / `a1-main-menu.css`.

The screen contract is small but strict:
- `Proto.screen('<ID>', { mount(root), triggers })` registers the implementation against an id declared in `screens/<group>/index.js`.
- `mount(root)` receives the stage `screenEl` element — the `div#stage-screen` node inside the scaled stage — fills it, and returns a cleanup function.
- Load-on-demand fetches `.js` and `.css` only once per path and caches them in the global `assets` table.
- Errors surface as readable frames or console warnings; they do not crash the prototype.

**Section sources**
- [README.md:86-140](../../../../ui-prototype/README.md#L86-L140)
- [index.js:1-15](../../../../ui-prototype/screens/core/index.js#L1-L15)

## Three-step workflow

### Step 1 — Create the screen script
Create `screens/<group>/<file>.js`. The file name must be **lower-case**, start with the upper-case screen id, and use hyphens instead of spaces — for example `a1-main-menu.js` for id `A1`. The lower-case name must later match exactly the value you set for `file` in the group index.

Use a self-executing wrapper so the file runs as a plain `<script>` without modules:

```js
/* <group>/<file>.js */
(function () {
  Proto.screen('A1', {
    mount: function (root) {
      root.innerHTML = '<div class="a1-wrap">...</div>';
      var stopBar = Proto.currencyBar(root.querySelector('[data-currency-bar]'));
      root.querySelector('.c-back').addEventListener('click', function () {
        Proto.back();
      });
      return function () { stopBar(); };       // cleanup
    },
    triggers: [{ label: 'Demo step', run: function () {} }]   // optional
  });
})();
```

What each option does:
- `mount(root)` — fill the provided DOM node and wire listeners or subscriptions. Return a cleanup function that undoes everything.
- `triggers` — an optional array of demo buttons the shell renders above the stage; useful when a screen has no natural trigger in the UI.
- `file:` — the lower-case base name; leave it off while the screen is still a concept so the shell shows the pending instructions frame.

The README documents the full markup construction pattern: compose one string through `root.innerHTML`, query the pieces by id or class, initialise `Proto.currencyBar()` with the `[data-currency-bar]` host, store the returned cleanup, subscribe to state changes, re-render changed regions, and return a single cleanup that cancels timers, unsubscribes state, and detaches event listeners.

**Section sources**
- [README.md:93-116](../../../../ui-prototype/README.md#L93-L116)
- [index.js:1-15](../../../../ui-prototype/screens/core/index.js#L1-L15)

### Step 2 — Create the screen stylesheet
Create `screens/<group>/<file>.css` next to the script. Every selector must be prefixed with the screen id, such as `a1-`, so nothing leaks into adjacent screens. Derive colours, sizes, spacing and motion from `css/tokens.css`; prefer component classes first. Only add a custom rule if the component layer lacks what the screen needs, and note why in your report.

The reference main menu derives edge chrome, navigation rows, lockup placement, notice strip height, button dimensions and generated-art veiling from tokens and component classes; generated scene art is wrapped in a hidden container with a scrim overlay so widgets stay readable over it.

**Section sources**
- [README.md:135-140](../../../../ui-prototype/README.md#L135-L140)

### Step 3 — Register `file` in the group index
Edit `screens/<group>/index.js` and add or update the entry:

```js
{ id: 'A1', name: 'Main menu', file: 'a1-main-menu' },
```

Keep the canonical uppercase id and human-readable name; `file` is just the lower-case hyphenated base name. While the screen is still a draft, omit `file` entirely — the shell then shows the pending instructions frame and counts it as built only once the file is present.

**Section sources**
- [index.js:1-15](../../../../ui-prototype/screens/core/index.js#L1-L15)

## Screen contract and the role of `root`
`Proto.group(key, label, screens)` declares the group and all its entries. Each entry needs at least `id` and `name`; `file`, `group`, `def` and `error` are filled or guarded by the registry. `Proto.screen(id, def)` looks up that entry and stores the definition; calling it before declaring the id logs `"Proto.screen: unknown screen …"` and returns early.

`mount(root)` receives `screenEl`, which is the `div#stage-screen` element managed by the shell — the current screen's viewport content. It does not receive the whole `#stage`. Build markup into `root.innerHTML`, query elements beneath `root`, attach listeners, and subscribe to state. Always return a single cleanup function even when there is nothing to undo; the shell treats a non-function return as `null` and continues safely.

The shell keeps `{ entry, cleanup }` on the active reference. During navigation, `unmount()` invokes the previous cleanup inside a try/catch, then clears `current` and wipes `screenEl.textContent`. Any thrown error is logged rather than aborting the swap, so one broken cleanup cannot block navigation elsewhere.

**Section sources**
- [core.js:24-93](../../../../ui-prototype/js/core.js#L24-L93)
- [shell.js:218-240](../../../../ui-prototype/js/shell.js#L218-L240)

## Load-on-demand lifecycle
Navigation starts from `Proto.go(id)` or the hashchange listener. `show()` validates the entry, updates the trail and URL, then decides what to load. When `entry.file` is truthy, it calls `Promise.all([loadScript(...), loadStyle(...)]);` otherwise it uses `Promise.resolve()`. Both branches pass control to the inner `swap()` function after settling.

`loadScript(src)` skips creation of a `<script>` element if `assets[src]` already exists and returns the cached promise; `loadStyle(href)` does the same for the stylesheet. Failures differ: a script rejection carries an actual error, while a style failure logs a warning (`Could not load … - the screen will render unstyled`) and still resolves, because a missing stylesheet should never block mounting.

Inside `swap()`:
1. `unmount()` cleans up the previous screen.
2. The stage gets the class `stage__screen` plus the lower-case id, and `data-screen` is set to the id.
3. If `entry.file` is falsy → `renderPending(entry)`.
4. Otherwise, if `entry.def` is empty → `renderPending(entry, reason || 'The script loaded but never called Proto.screen("' + id + '").')`.
5. Otherwise → call `entry.def.mount(screenEl)`, wrap the result with `typeof cleanup === 'function' ? cleanup : null`, and store it.
6. If `mount()` throws, log `"Mounting " + id + " failed"` and render `renderError(entry, err)`.
7. Finally `renderTriggers(entry)` and sync focus / live region / readiness.

```mermaid
flowchart TD
    Go(["go(id)"]) --> Lookup{"Entry found?"}
    Lookup -->|No| Warn["Warn: Proto.go: unknown screen<br/>toast: Unknown screen"]
    Lookup -->|Yes| HasFile{"entry.file set?"}
    HasFile -->|No| ResolveEmpty["Promise.resolve()"]
    HasFile -->|Yes| LoadAll["loadScript(group/file.js)<br/>loadStyle(group/file.css)<br/>cached in assets"]
    ResolveEmpty --> Swap
    LoadAll --> Unmount["unmount(previous)"] --> Swap
    Swap --> Class["Apply stage__screen + id<br/>set data-screen"]
    Class --> FileCheck{"entry.file?"}
    FileCheck -->|No| PendingA["renderPending()"]
    FileCheck -->|Yes| DefCheck{"entry.def?"}
    DefCheck -->|No| PendingB["renderPending(hint): never called<br/>Proto.screen(...)"]
    DefCheck -->|Yes| MountTry["try { mount(screenEl) }"]
    MountTry --> Ok["Store {entry, cleanup}<br/>show triggers"]
    MountTry --> Throw["throw"]
    Throw --> Err["console.error Mounting ... failed<br/>renderError(): Screen failed to mount"]
```

**Diagram sources**
- [shell.js:257-328](../../../../ui-prototype/js/shell.js#L257-L328)
- [shell.js:55-112](../../../../ui-prototype/js/shell.js#L55-L112)
- [core.js:24-93](../../../../ui-prototype/js/core.js#L24-L93)

**Section sources**
- [shell.js:55-112](../../../../ui-prototype/js/shell.js#L55-L112)
- [shell.js:218-328](../../../../ui-prototype/js/shell.js#L218-L328)

## Error handling and visible frames
Four distinct outcomes map to specific messages:

| Trigger | Where it happens | Message shown to the developer |
| --- | --- | --- |
| `entry.file` is absent or falsy | `swap()` when `!entry.file` | "Not built yet. Create `screens/<group>/<base>.js` and `.css`, then set `file:'<base>'` ..." |
| Script loaded but `entry.def` is unset | `swap()` when `!entry.def` | Same pending frame, plus reason containing `never called Proto.screen("` |
| `mount()` threw | `catch` around `mount()` | Header "Screen failed to mount", followed by the error message |
| `Proto.go(id)` id not registered | Start of `show()`, before loading | Console `warn: Proto.go: unknown screen "<id>"` plus toast `Unknown screen <id>` |

A style-load failure is softer than the others: it warns that the screen will render unstyled but resolves successfully, so the rest of the flow proceeds. Cleanup failures during `unmount()` also do not cancel the swap; they log `Cleanup of <id> failed` with the exception.

Because asset requests are keyed by the absolute path including the `BASE` prefix, a second navigation to the same screen reuses both the script and stylesheet promises and does not execute the script a second time. This is why a one-time setup call placed outside `mount()` can run more than once unintentionally — keep imperative side effects behind `mount()` or gate them with a flag.

**Section sources**
- [shell.js:257-328](../../../../ui-prototype/js/shell.js#L257-L328)
- [shell.js:55-112](../../../../ui-prototype/js/shell.js#L55-L112)

## Cleanup, triggers and accessibility

### Cleanup
Return a single function from `mount()`. Use it to clear intervals and timers, unsubscribe state subscriptions, and remove event listeners attached to `root` or its descendants. The shared `currencyBar()` helper demonstrates the expected shape: it adds a class, builds pill buttons, subscribes to `Proto.state`, animates increments, and returns a function that calls the subscription unsubscribe and clears the per-pill animation intervals. Any screen holding that return value and invoking it in the cleanup will drain those timers correctly.

The shell wraps the cleanup call in try/catch and prints `Cleanup of <id> failed` rather than surfacing it as a page-level error. Do not rely on a thrown cleanup being fatal; make teardown robust.

### Triggers
`triggers: [{ label, run }]` is optional. When present, `renderTriggers()` creates a labeled "Demo" row above the stage and one `.sw__tool` button per trigger. Clicking runs `trigger.run()` inside try/catch, logging `Demo trigger "<label>" failed` with the exception. Because the handlers run on the open screen, they can mutate `Proto.state` freely; this makes triggers useful for stepping through states that have no real user action, such as opening a particular sheet or simulating damage.

### Accessibility anchors
Accessibility responsibilities split between the screen and the shell:
- The screen supplies `aria-label` on icon-only controls (`Back`, `Close`), marks purely decorative panels or dots with `aria-hidden="true"`, and toggles `aria-current` on the active rail row alongside `aria-pressed` and `aria-disabled` where relevant.
- The shell updates `aria-current` for the focused screen row in `syncNav()`, sets `aria-selected` on group tabs, exposes `role="tablist"` / `role="tabpanel"` / `aria-controls` / `aria-labelledby` on the switcher chrome, and reflects the current screen in the `#live` live region via `liveEl.textContent = entry.id + ' ' + entry.name + (entry.def ? '' : ', pending')`.
- Avoid overriding the live region directly; let the shell own the announcement line.

**Section sources**
- [shell.js:218-240](../../../../ui-prototype/js/shell.js#L218-L240)
- [shell.js:112-199](../../../../ui-prototype/js/shell.js#L112-L199)
- [components.js:20-125](../../../../ui-prototype/js/components.js#L20-L125)
- [README.md:86-140](../../../../ui-prototype/README.md#L86-L140)

## Checklist for every new screen
- **Naming and registration**
  - Lower-case, hyphenated file name starting with the screen id.
  - Call `Proto.screen('<UPPER-ID>', {...})` from that file.
  - Set `file: '<lower-case-base>'` in `screens/<group>/index.js`.
- **Markup and components**
  - Build the DOM through `root.innerHTML` and scope selectors with the screen id.
  - Provide the `[data-currency-bar]` host when using `Proto.currencyBar(host)`.
  - Store the cleanup return value of every helper that installs side effects and invoke it from the returned cleanup.
  - Tag generated `<img>` elements with `data-art="ai"`.
- **Tokens and styling**
  - Derive colours, sizes, spacing and transitions from tokens.
  - Prefix every selector with the screen id.
  - Prefer component classes; document any custom rule that has no component equivalent.
- **Accessibility**
  - Label icon-only controls with `aria-label`.
  - Mark decorative content with `aria-hidden="true"`.
  - Update `aria-current`, `aria-pressed` and `aria-disabled` as state changes.
  - Let the shell manage `#live` announcements; do not replace them.
- **Motion and responsiveness**
  - Honour `prefers-reduced-motion` via `Proto.reducedMotion()`.
  - Keep brief animations consistent with token easing and duration.
- **Input design**
  - Readable text is at least 13 px; smaller sizes are decorative micro labelling only.
  - Tappable targets are at least 44 × 44 px.
  - Anchor chrome to stage edges and keep content within the 693 px safe area.
- **Lifecycle and state**
  - Return a single cleanup function from `mount()`.
  - Clean up listeners, intervals, timeouts and subscriptions.
  - Put values that must survive leaving or restarting the screen in `Proto.state` instead of local variables.
- **Routing**
  - Navigate forward with `Proto.go(id)` and backward with `Proto.back()`.
  - Match the id used in `Proto.screen()` with the index entry exactly.

## Note about shared state
State lives in memory in `Proto.state`: currencies, tracked quest, waypoint, inbox read state and anything else added through `state.update({ myKey: value })`. A reload restores defaults, and the reset action calls `Proto.state.reset()` from the switcher tools. Anything kept only in a local variable inside `mount()` or a module closure is lost when navigating away or resetting. Values that several screens must agree on — currency totals, flags, selections — belong in `Proto.state`, subscribed through `state.subscribe(callback)` and removed in cleanup. The currency bar itself demonstrates the pattern: it reads the snapshot, animates incremental changes, and unsubscribes in its cleanup.

**Section sources**
- [README.md:140-200](../../../../ui-prototype/README.md#L140-L200)
- [components.js:20-125](../../../../ui-prototype/js/components.js#L20-L125)
- [shell.js:112-160](../../../../ui-prototype/js/shell.js#L112-L160)