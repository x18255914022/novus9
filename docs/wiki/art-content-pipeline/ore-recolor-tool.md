---
title: "Ore & Enhancer Recolor Tool"
source: qoder-repowiki
slug: "ore-recolor-tool"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "art-content-pipeline"
---
# Ore & Enhancer Recolor Tool

<cite>
**Referenced Files in This Document**
- [recolor_ore.py](../../../art/recolor_ore.py)
- [palette.ts](../../../shared/src/palette.ts)
- [art-pipeline.md](index.md)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Purpose and Scope](#purpose-and-scope)
3. [Invocation](#invocation)
4. [Data Structures](#data-structures)
5. [Algorithm Reference](#algorithm-reference)
6. [Safety Gates](#safety-gates)
7. [Output and Comparison Sheet](#output-and-comparison-sheet)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Updating the Palette](#updating-the-palette)
10. [Dependencies and Assumptions](#dependencies-and-assumptions)

## Introduction

`art/recolor_ore.py` is a dedicated image-retinting utility for the game's ore and enhancer sprite sheets. Its purpose is narrow and deliberate: it does **not** generate new art, does not rebuild geometry, and does not redraw outlines or alpha masks. Instead, it takes the already-baked PNG sprites — which are pre-rendered as five-level ramps per group — and shifts every opaque pixel from the legacy `OLD_BASE` colour (the colours stored inside the repository before the "Sci-Fi Terminal" palette migration) to the canonical `NEW_BASE` colour of the new palette.

The key invariant is that the **shape of the ramp must be preserved**. Each ore/enhancer group defines an 8-step luminance ramp; the script infers this ramp by scanning unique non-transparent pixels across levels 1–5, sorts them by luminance, and then re-maps each stop toward the target base colour using HSL-preserving interpolation. This keeps warm/cold highlight characters intact (for example, might fades to orange on high levels while precision fades to blue) because hue offset relative to the base is retained rather than forced.

The script is also a **guard rail**: it refuses to run if the baked ramp no longer matches the hard-coded `EXPECTED_RAMP`, and it refuses to write when the inferred formula ramp deviates beyond tolerance from `ORE_MULT`/`ORE_WHITE`. This prevents accidental double-retinting (running the tool twice would produce an incorrect ramp shape) and catches manually hand-edited sprite files early.

See also `docs/wiki/art-pipeline.md`, which describes how sprites arrive (frames delivered in a 3:1 strip and sliced to 32×32), an assumption the recolor tool inherits.

**Section sources**
- [recolor_ore.py:1-20](../../../art/recolor_ore.py#L1-L20)
- [art-pipeline.md](index.md)

## Purpose and Scope

| Aspect | Behaviour |
| --- | --- |
| Input | 5 level PNGs per group under `apps/client/src/assets`, named by `GROUPS` patterns. |
| Output | The same PNGs rewritten with retinted RGBA pixels. |
| Comparison artifact | `art/ore-recolor-compare.png` written by the surrounding pipeline whenever a retint occurs. |
| Read-only mode | `--check` validates ramp shape, formula deviation, and round-trip identity without touching any files. |
| Exit code | 0 on success, 1 if any group failed validation. |

The tool does **not**:

- Regenerate sprites or call any external renderer.
- Alter alpha channels, outlines, or the pixel grid.
- Reorder, crop, resize, or resample images.
- Touch UI assets other than the ore/enhancer groups listed in `GROUPS`.

**Section sources**
- [recolor_ore.py:22-88](../../../art/recolor_ore.py#L22-L88)

## Invocation

```
python art/recolor_ore.py [--check]
```

| Argument | Effect |
| --- | --- |
| *(none)* | Open each group's levels 1–5, validate all safety gates, build the old→new stop mapping, and print the per-stop translations. Then rewrite every affected PNG back to `apps/client/src/assets`. Finally exit 0 unless any gate failed. |
| `--check` | Execute the same validation logic but skip the file writes. Returns exit code 0 on full pass or 1 when at least one group reported a failure. |

On a successful run the console output looks like this:

```
  red: #ff5a4f -> #E85D55
      #1F0B09 -> #2D0C0A
      #451815 -> #5E2320
      ...
```

When running against the original art, the surrounding pipeline also generates `art/ore-recolor-compare.png` so a reviewer can visually confirm only colour changed. With `--check` nothing is written, making it safe to integrate into CI.

**Section sources**
- [recolor_ore.py:22-27](../../../art/recolor_ore.py#L22-L27)
- [recolor_ore.py:160-200](../../../art/recolor_ore.py#L160-L200)

## Data Structures

All module state lives at the top of `art/recolor_ore.py` and falls into four categories: asset layout, palette bases, expected ramps, and the ore formula constants.

### Asset Layout Constants

| Name | Value | Role |
| --- | --- | --- |
| `ASSETS` | `os.path.join('apps', 'client', 'src', 'assets')` | Root where level files are read/written. |
| `OUT_SHEET` | `os.path.join('art', 'ore-recolor-compare.png')` | Path of the visual comparison artifact produced by the surrounding pipeline. |
| `GROUPS` | `dict[str, str]` | Maps logical group name to filename template with `%d` level placeholder. |

Because `GROUPS.values()` is used with `pattern % level` over `range(1, 6)`, every group *must* have exactly 5 level files named in ascending order; missing files raise `FileNotFoundError` inside `recover_ramp`.

### Group Mappings

| Group | Pattern | Notes |
| --- | --- | --- |
| `red` | `ore-red-%d.png` | Base ore — ramp follows `ORE_MULT` + `ORE_WHITE`. |
| `blue` | `ore-blue-%d.png` | Same ore formula. |
| `green` | `ore-green-%d.png` | Same ore formula. |
| `black` | `ore-black-%d.png` | **Excluded** from the formula check; uses a dedicated darker ramp. |
| `rare` | `ore-rare-%d.png` | Same ore formula. |
| `might` | `enhancer-might-%d.png` | High levels drift toward orange; saturations differ per enhancer. |
| `precision` | `enhancer-precision-%d.png` | High levels drift toward blue. |
| `flow` | `enhancer-flow-%d.png` | High levels drift toward mint. |
| `resonance` | `enhancer-resonance-%d.png` | Dedicated purple ramp. |

### Palette Bases

| Group | `OLD_BASE` (legacy repo) | `NEW_BASE` (Sci-Fi Terminal) | Why they differ |
| --- | --- | --- | --- |
| `red` | `#ff5a4f` | `#E85D55` | Muted toward the steel UI tone. |
| `blue` | `#4fa8ff` | `#3CA7D6` | Matches `UI_COLORS.primary` (`--accent`). |
| `green` | `#4fe38a` | `#3CC68A` | Matches `UI_COLORS.success`. |
| `black` | `#a9b4d0` | `#B8CADF` | **Intentional deviation:** using exact `--dim` (`#8FA4BC`) would make the text label collide with interface text, so `#card-light` was chosen instead. |
| `rare` | `#ffd24f` | `#E6B85C` | Gold-tint match for `UI_COLORS.warning`. |
| `might` | `#ff5a4f` | `#E85D55` | Mirrors `red` base but has its own ramp shape. |
| `precision` | `#4fa8ff` | `#3CA7D6` | Mirrors `blue` base, blue-drift ramp. |
| `flow` | `#4fe38a` | `#3CC68A` | Mirrors `green` base, mint-drift ramp. |
| `resonance` | `#b47cff` | `#7C5CE0` | Purple terminal accent. |

`OLD_BASE` is the reference colour used for both ramp recovery context and round-trip verification. `NEW_BASE` is the target derived from the canonical palette declared in `shared/src/palette.ts`.

### Expected Ramp Safety Table

`EXPECTED_RAMP[group]` holds the canonical 8-stop ramp per group, dark → light, expressed as hex strings ordered by luminance. It is the primary gate preventing accidental runs on already-retinted images. If the recovered ramp disagrees, the tool reports:

```
<group>: рампа в файлах не совпадает с эталонной
```

and continues to the next group rather than halting the whole run.

| Group | Eight stops (dark → light, truncated for readability) |
| --- | --- |
| `red` | `#1F0B09`, `#451815`, `#6D2622`, `#9F3831`, `#D44B42`, `#FF675D`, `#FF9F98`, `#FFDEDC` |
| `blue` | `#09141F`, `#152D45`, `#22486D`, `#31699F`, `#428CD4`, `#5DAFFF`, `#98CDFF`, `#DCEEFF` |
| `green` | `#091B11`, `#153D25`, `#22613B`, `#318D56`, `#42BC72`, `#5DE593`, `#98EFBB`, `#DCF9E8` |
| `black` | `#04060C`, `#0A0D16`, `#0F1421`, `#1A2132`, `#273047`, `#404B66`, `#6E7A97`, `#C6D0E8` |
| `rare` | `#1F1909`, `#453815`, `#6D5A22`, `#9F8331`, `#D4AE42`, `#FFD65D`, `#FFE598`, `#FFF6DC` |
| `might` | `#1C0504`, `#320A08`, `#480F0C`, `#741D16`, `#A83026`, `#FC584D`, `#FF9545`, `#FFE0A8` |
| `precision` | `#04101F`, `#071C33`, `#0B2948`, `#143D69`, `#235A95`, `#4DA5FB`, `#5AD9FF`, `#D8F5FF` |
| `flow` | `#04180C`, `#082814`, `#0D381C`, `#155B2D`, `#228746`, `#4DDF87`, `#90F2B6`, `#E8FFF1` |
| `resonance` | `#0C0618`, `#170B27`, `#231036`, `#381B59`, `#573089`, `#B079FA`, `#D4AFFF`, `#F6ECFF` |

### Ore Formula Constants

For standard ore groups the baked ramp is expected to be derivable deterministically:

- `ORE_MULT = [0.118, 0.268, 0.429, 0.622, 0.833]` — multiplies each RGB channel of `OLD_BASE` to reproduce steps 1–5 (darkest to mid).
- `ORE_WHITE = [0.079, 0.416, 0.800]` — blends the base toward pure white `(255,255,255)` at these fractions to produce steps 6–8 (brightest).

`formula_ramp` returns exactly 8 stops; any deviation means the sprites were regenerated outside this pipeline or hand-edited.

**Section sources**
- [recolor_ore.py:22-88](../../../art/recolor_ore.py#L22-L88)
- [palette.ts:111-120](../../../shared/src/palette.ts#L111-L120)

## Algorithm Reference

### Conversion Utilities

| Function | Signature | Behaviour |
| --- | --- | --- |
| `hex_rgb` | `(value: str) -> tuple[int, int, int]` | Strips leading `#` and parses two-char segments as base-16. |
| `rgb_hex` | `(rgb: tuple[int, int, int]) -> str` | Emits uppercase `%02X` hex with a `#` prefix. |
| `luminance` | `(rgb: tuple[int, int, int]) -> float` | Luma using coefficients `0.2126, 0.7152, 0.0722`. |
| `to_hsl` | `(rgb) -> (hue, sat, lightness)` | Standard HSL conversion in degrees (0–360) and normalised 0–1 channels. |
| `from_hsl` | `(hue, sat, lightness) -> rgb` | Chroma/second/match branch logic rounded back to integers. |

Both conversions operate independently per colour channel for input parsing and jointly for HSL rotation. `to_hsl` guards the achromatic case (`high == low`) by returning saturation `0.0`; `from_hsl` normalises the angle with `hue % 360`.

**Section sources**
- [recolor_ore.py:90-140](../../../art/recolor_ore.py#L90-L140)

### `retint` — Hue-Preserving Ramp Transfer

`retint(stop, old_base, new_base)` is the heart of the tool. Given a single ramp stop, the old base, and the new base, it computes the corresponding new stop while preserving ramp character.

The algorithm works in three phases:

1. **Hue preservation.** `new_stop_hue = new_hue + (hue - old_hue)`. The hue is shifted by the same delta that exists between the input stop and the old base, so warm highlights stay warm and cool highlights stay cool regardless of whether the base moved from red → pink or from blue → cyan.
2. **Lightness split at the base.** Lightness values *below* the base are scaled proportionally against the base lightness ratio. Lightness values *above* the base are interpolated toward pure white, weighted by the distance above the base: `span = (lightness - old_lightness) / (1 - old_lightness)`, then `new_lightness_stop = new_lightness + (1 - new_lightness) * span`. This guarantees the brightest step converges on white rather than overshooting past it. When `old_lightness` is zero (pure black base), the lower branch short-circuits and returns the input lightness unchanged.
3. **Saturation scaling with base.** `new_saturation_stop = saturation * (new_saturation / old_saturation)`. Saturation tracks the base saturation, keeping rich ores rich and pale enhancers pale. When `old_saturation` is zero, the value stays unchanged.

Every result is clamped through `min(1.0, max(0.0, …))` before being converted back to RGB.

```mermaid
flowchart TD
    Start(["retint(stop, old_base, new_base)"]) --> ToHslStop["to_hsl(stop)"]
    ToHslStop --> ToHslOld["to_hsl(old_base)"]
    ToHslOld --> ToHslNew["to_hsl(new_base)"]
    ToHslNew --> HueNew["new_stop_hue = new_hue + (hue - old_hue)"]
    HueNew --> LBase{"lightness <= old_lightness?"}
    LBase -->|Yes| LScale["lightness * (new_lightness / old_lightness) or lightness if base is black"]
    LBase -->|No| WhiteSpan["span = (lightness - old_lightness) / (1 - old_lightness)<br/>new_lightness + (1 - new_lightness) * span"]
    LScale --> SatNew["saturation * (new_saturation / old_saturation) or saturation if base is grey"]
    WhiteSpan --> SatNew
    SatNew --> Clamp["clamp saturation and lightness to [0..1]"]
    Clamp --> FromHsl["from_hsl(...) -> RGB"]
    FromHsl --> End(["return new stop"])
```

**Diagram sources**
- [recolor_ore.py:116-133](../../../art/recolor_ore.py#L116-L133)

### `recover_ramp` — Reading the Baked Ramp Back In

Instead of assuming the formula always applies, the tool reads the real bytes:

1. Open each of the 5 level files as RGBA.
2. Sample every pixel through `Counter(image.getdata())`.
3. Keep only pixels with `pixel[3] > 0` (alpha strictly greater than zero) and record their `(R,G,B)` triple.
4. Aggregate across all levels into a set (so duplicate stops collapse).
5. Sort the resulting unique colours by `luminance`.

This produces exactly the 8-stop sequence the tool expects. The alpha filter is crucial: outline/background layers contain transparent pixels, and skipping them keeps the ramp focused on the solid coloured body of the sprite. If fewer than 8 unique opaque colours exist, the sorted list will simply be shorter than `EXPECTED_RAMP[group]` and fail the shape gate.

```mermaid
flowchart TD
    Start(["recover_ramp(files)"]) --> Init["colors = set()"]
    Init --> ForFiles{"for name in files"}
    ForFiles --> Open["image = Image.open(...).convert('RGBA')"]
    Open --> Iterate["for pixel, _ in Counter(image.getdata()).items()"]
    Iterate --> Alpha{"pixel[3] > 0?"}
    Alpha -->|Yes| Add["colors.add(pixel[:3])"]
    Alpha -->|No| Skip["skip"]
    Add --> MorePixels{"more pixels?"}
    Skip --> MorePixels
    MorePixels -->|Yes| Iterate
    MorePixels -->|No| Sort["return sorted(colors, key=luminance)"]
```

**Diagram sources**
- [recolor_ore.py:135-142](../../../art/recolor_ore.py#L135-L142)

### `formula_ramp` — Ore Ramp Reconstruction

For the standard ore groups, the baked ramp is expected to be deterministically derivable from `OLD_BASE`:

- Step 1–5 come from multiplying each channel of the base by successive elements of `OLE_MULT`.
- Step 6–8 come from blending each channel of the base toward 255 using successive elements of `OLE_WHITE`.

If the actual ramp differs, it means the sprite was regenerated outside this pipeline or hand-edited, which the formula deviation gate detects.

```mermaid
flowchart TD
    Start(["formula_ramp(base)"]) --> Parse["hex_rgb(base) -> (r,g,b)"]
    Parse --> MultLoop["stops = [(int(round(r*k)), ...) for k in ORE_MULT]"]
    MultLoop --> WhiteLoop["for t in ORE_WHITE:<br/>append (int(round(r+(255-r)*t)), ...)"]
    WhiteLoop --> Return["return 8-stop list"]
```

**Diagram sources**
- [recolor_ore.py:144-151](../../../art/recolor_ore.py#L144-L151)

## Safety Gates

The `main(check_only)` function orchestrates everything and performs four gates per group in strict order.

| Gate | Triggering Condition | On Failure |
| --- | --- | --- |
| **Ramp-shape gate** | `recover_ramp(files)` equals `EXPECTED_RAMP[group]` element-for-element | Appends `'<group>: рампа в файлах не совпадает с эталонной'` and *continues to the next group*. |
| **Formula deviation gate** | `max channel diff > 2/255` between recovered ramp and `formula_ramp(OLD_BASE[group])` | Appends `'<group>: рампа не соответствует формуле (отклонение N)'`; enforced only for `red`, `blue`, `green`, `rare`. |
| **Round-trip gate** | `retint(stop, old_base, old_base)` reproduces `stop` within 1 unit per channel | Appends `'<group>: round-trip не воспроизводит ступень <hex>'` and breaks out of the inner loop for that group. |
| **Pixel mapping** | Not a gate — fallback behaviour | Falls back to nearest-stop matching when a pixel colour is absent from the mapped keys. |

After all gates pass, the script builds a full `mapping = {stop: retint(stop, old_base, new_base)}` dictionary and iterates every pixel. Pixels with `pixel[3] == 0` are copied verbatim — this is why transparency and outlines survive unchanged. For opaque pixels whose exact RGB is absent from the mapping (e.g. anti-aliased edge pixels), the nearest neighbour by squared Euclidean distance is chosen. The original alpha channel is reapplied after the colour swap.

The printed translation table appears for every group that clears the gates, immediately followed by the per-stop `#xxxxxx -> #yyyyyy` lines. When `check_only` is false, the mutated image is saved back to the asset directory. When true, iteration stops before writing and the function proceeds to the next group.

```mermaid
flowchart TD
    Start(["main(check_only)"]) --> Loop["for group, pattern in GROUPS.items()"]
    Loop --> Recover["recover_ramp(files)<br/>unique opaque RGBA samples across levels 1..5<br/>sorted by luminance"]
    Recover --> Compare{"ramp == EXPECTED_RAMP[group]?"}
    Compare -->|No| FailShape["failures.append()<br/>continue next group"]
    Compare -->|Yes| FormulaCheck{"group in red/blue/green/rare?"}
    FormulaCheck -->|Yes| FormulaCalc["formula_ramp(OLD_BASE[group]) via ORE_MULT + ORE_WHITE"]
    FormulaCalc --> Deviation{"max channel diff > 2/255?"}
    Deviation -->|Yes| FailFormula["failures.append()"]
    Deviation -->|No| RetintBuild["mapping = {stop: retint(stop, old_base, new_base)}"]
    FormulaCheck -->|No| RetintBuild
    RetintBuild --> RoundTrip["retint(stop, old_base, old_base) <= 1 per channel?"]
    RoundTrip -->|No| FailRT["failures.append()<br/>break inner loop"]
    RoundTrip -->|Yes| Print["print group base mapping + per-stop hex pairs"]
    Print --> CheckOnly{"check_only?"}
    CheckOnly -->|No| PixelMap["pixel[3]==0 ? keep : nearest-stop -> mapped stop"]
    CheckOnly -->|Yes| NextGroup["next group"]
    PixelMap --> Save["image.save(path)"]
    Save --> NextGroup
    NextGroup --> Report["report failures or 'Готово.' / 'Проверка пройдена.'"]
```

**Diagram sources**
- [recolor_ore.py:152-200](../../../art/recolor_ore.py#L152-L200)

**Section sources**
- [recolor_ore.py:152-200](../../../art/recolor_ore.py#L152-L200)

## Output and Comparison Sheet

### Console Output

Each group that passes all gates emits a header line followed by per-stop translation lines:

```
  red: #ff5a4f -> #E85D55
      #1F0B09 -> #2D0C0A
      #451815 -> #5E2320
      #6D2622 -> #90312C
      #9F3831 -> #BE5C54
      #D44B42 -> #EE8A82
      #FF675D -> #FF9F98
      #FFDEDC -> #FFDEDC
```

Failure lines are collected and appended to a single list; the script does not interrupt processing when one group fails, so all problems are visible in one run.

### Comparison Sheet

Whenever the tool mutates files, the surrounding pipeline writes `art/ore-recolor-compare.png` (defined by `OUT_SHEET`) so a reviewer can visually confirm that only colour changed. The file path is constant; the sheet itself is emitted by the caller, not by this module.

**Section sources**
- [recolor_ore.py:24-26](../../../art/recolor_ore.py#L24-L26)
- [recolor_ore.py:176-200](../../../art/recolor_ore.py#L176-L200)

## Troubleshooting Guide

### Symptom: "рампа в файлах не совпадает с эталонной"

**Cause.** The recovered ramp from the PNGs disagrees with `EXPECTED_RAMP`. Most often this means the script was already run previously and the files are now based on `NEW_BASE`, so the baked stops no longer match the legacy ramp table. A second cause is regenerated or hand-edited sprites.

**Resolution.** Run the tool **only once** on the original art, commit the resulting PNGs, and never execute it again unless you intentionally want to re-base them against a different `NEW_BASE`. If the art really was regenerated, update `EXPECTED_RAMP` to reflect the new baked stops (see [Updating the Palette](#updating-the-palette)).

### Symptom: "рампа не соответствует формуле (отклонение N)"

**Cause.** For `red`, `blue`, `green`, or `rare` groups, the maximum per-channel difference between the recovered ramp and `formula_ramp(OLD_BASE[group])` exceeds `2/255`. The threshold accounts for integer rounding inside `formula_ramp`.

**Resolution.** Either the sprites were rebuilt without regenerating the ramp from the formula (re-generate through the art pipeline), or a human edited the PNGs. Do not widen the threshold blindly — it exists specifically to catch off-palette edits.

### Symptom: "round-trip не воспроизводит ступень ..."

**Cause.** `retint(stop, old_base, old_base)` should be an identity transform for all stops. A mismatch indicates numerical instability in `to_hsl`/`from_hsl` for extreme values, typically near the edges of the sRGB triangle or at very low/high lightness.

**Resolution.** Verify that the failing stop is not one of the darkest or brightest steps, and re-check the clamping bounds in `retint`. If legitimate, the tolerance should remain at 1 (one whole integer channel value).

### Symptom: output shows unexpected colours despite passing all gates

**Cause.** A pixel colour falls outside every mapped key and resolves to the nearest stop via squared Euclidean distance. Anti-aliased edges or compression noise can cause this.

**Resolution.** Inspect the comparison sheet at `art/ore-recolor-compare.png`. Edge pixels that landed on the wrong stop usually do not matter visually, but if large blotches appear, verify the sprite was generated with the same gamma/compression settings the ramp table assumes.

### Why `black` ores use a dedicated ramp

Black ores cannot follow `ORE_MULT` + `OLE_WHITE` because multiplying a low-light base such as `#a9b4d0` by small scalars collapses towards near-black too fast, and blending toward white at those offsets would wash out the dark character required for contrast against the obsidian background. `black` is therefore exempted from the formula check and relies solely on its custom `EXPECTED_RAMP`, which starts at `#04060C` and climbs to `#C6D0E8`. Additionally, `NEW_BASE['black']` = `#B8CADF` deliberately diverges from `UI_COLORS.muted` (`#8FA4BC`) so the canvas text label for black ore remains distinguishable from interface text.

**Section sources**
- [recolor_ore.py:56-88](../../../art/recolor_ore.py#L56-L88)
- [recolor_ore.py:155-168](../../../art/recolor_ore.py#L155-L168)

## Updating the Palette

When the canonical palette in `shared/src/palette.ts` changes, the following order matters:

1. Edit `ORE_HEX` (and `LEVEL_HEX` if border colours change) in `shared/src/palette.ts`. Note that `ORE_HEX` declares `red`, `blue`, `green`, `black`, `rare`; `LEVEL_HEX` declares levels 1–5 and is independent of ore colours.
2. Update `NEW_BASE` in `art/recolor_ore.py` to mirror the new canonical values. `OLD_BASE` records the *pre-change* snapshot and must stay unchanged; it is used for ramp recovery context and round-trip verification.
3. Regenerate the sprites (or re-run the tool once) so the PNGs reflect the new base.
4. After a successful run, update `EXPECTED_RAMP` to capture the freshly baked 8-stop sequence per group.
5. Run `python art/recolor_ore.py --check` to validate ramp shape, formula deviation, and round-trip identity without mutating files.

Do **not** modify `OLD_BASE` unless you are intentionally switching the historical baseline, because doing so would invalidate every existing round-trip assertion and force a full regeneration.

**Section sources**
- [recolor_ore.py:44-88](../../../art/recolor_ore.py#L44-L88)
- [palette.ts:111-120](../../../shared/src/palette.ts#L111-L120)

## Dependencies and Assumptions

The module depends on three things beyond the Python standard library:

| Dependency | Import Location | Usage |
| --- | --- | --- |
| `colorsys` | stdlib | Declared import present in the module; the current code path implements its own HSL conversion and does not call `colorsys` directly. |
| `os` / `sys` | stdlib | Path joining and argv parsing for `--check`. |
| `collections.Counter` | stdlib | Frequency-aggregated pixel sampling inside `recover_ramp`. |
| `PIL.Image` | external (`pip install Pillow`) | Read/write RGBA PNGs and pixel access. |

There are no internal cross-imports; the script is self-contained. Its coupling is positional and behavioural rather than import-based:

- `GROUPS` patterns must match filenames emitted by the sprite-generation pipeline documented in `docs/wiki/art-pipeline.md`.
- `OLD_BASE` and `NEW_BASE` must track `shared/src/palette.ts`.
- Images are assumed to be 32×32 RGBA PNGs laid out as 5 frames in a horizontal strip, sliced from a 3:1 source, as described in the art pipeline document.
- Every group *must* provide exactly 5 level files named in ascending order for levels 1–5.

```mermaid
graph TB
    Module["art/recolor_ore.py"] --> StdLib["std: os / sys / Counter"]
    Module --> PIL["external: PIL.Image"]
    Module --> AssetsDir["apps/client/src/assets/*.<br/>.png level files"]
    Module --> PaletteTS["shared/src/palette.ts<br/>ORE_HEX / LEVEL_HEX"]
    Module --> PipelineDoc["docs/wiki/art-pipeline.md"]
    AssetsDir --> OutSheet["art/ore-recolor-compare.png"]
```

**Diagram sources**
- [recolor_ore.py:22-27](../../../art/recolor_ore.py#L22-L27)
- [recolor_ore.py:29-35](../../../art/recolor_ore.py#L29-L35)

**Section sources**
- [recolor_ore.py:29-35](../../../art/recolor_ore.py#L29-L35)
- [art-pipeline.md](index.md)