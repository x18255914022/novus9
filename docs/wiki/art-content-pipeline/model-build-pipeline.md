---
title: "Model Build Pipeline (Santa Chooty)"
source: qoder-repowiki
slug: "model-build-pipeline"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "art-content-pipeline"
---
# Model Build Pipeline (Santa Chooty)

<cite>
**Referenced Files in This Document**
- [build.py](../../../art/models/santa-chooty/build.py)
- [render_preview.py](../../../art/models/santa-chooty/render_preview.py)
- [verify.py](../../../art/models/santa-chooty/verify.py)
</cite>

## Table of Contents
1. Introduction
2. Project Structure
3. Core Components
4. Architecture Overview
5. Detailed Component Analysis
6. Dependency Analysis
7. Performance Considerations
8. Troubleshooting Guide
9. Artist Workflow
10. Conclusion

## Introduction
The Santa Chooty model build pipeline converts a raw RFDB export GLB plus its per-atlas PNG maps into a single, game-ready `santa-chooty.glb` and loose PBR images. It targets three rendering goals: one draw call, metric scale Y-up, and merged meshes sharing one skin. At the same time it documents and enforces a critical geometry decision: bake a uniform scale into the rig root rather than relying on a wrapper node, because Three.js applies the skin's `bindMatrix` before bone matrices, which would collapse the skeleton if a non-identity ancestor carried the transform.

Outputs:
- `./santa-chooty.glb`: single mesh with shared skin, tangent-space normals, metric scale 1.8 m, feet on `y = 0`, original animation set, and three PNG-backed textures (basecolor, normal, ORM).
- `./santa-chooty-basecolor.png`, `./santa-chooty-normal.png`, `./santa-chooty-orm.png`: standalone PBR maps derived from the source atlases.

Inputs live adjacent to this folder:
- `../chootysanta_rfdb.glb`: source GLB containing 12 meshes and two atlas textures inside the file.
- `../chootysanta-textures/*.png`: source atlas PNGs referenced by the build script, specifically `00_CHOOTYSANTA.png` and `01_CHOOTYSANTA_add.png`.

## Project Structure
```mermaid
graph TB
    A["../chootysanta_rfdb.glb"] --> B["build.py"]
    C["../chootysanta-textures/*.png"] --> B
    B --> D["./santa-chooty.glb"]
    B --> E["./santa-chooty-basecolor.png"]
    B --> F["./santa-chooty-normal.png"]
    B --> G["./santa-chooty-orm.png"]
    H["render_preview.py"] --> D
    H --> A
    I["verify.py"] --> D
    I --> A
    I --> J["../chootysanta-textures/*.png"]
```

Artists run `build.py` from `art/models/santa-chooty`, then use `render_preview.py` and `verify.py` in the same directory. All source paths are resolved relative to `__file__` through `HERE`.

**Section sources**
- [build.py:1-496](../../../art/models/santa-chooty/build.py#L1-L496)
- [render_preview.py:1-158](../../../art/models/santa-chooty/render_preview.py#L1-L158)
- [verify.py:1-238](../../../art/models/santa-chooty/verify.py#L1-L238)

## Core Components
- `read_glb` / `write_glb`: low-level glTF 2 binary reader/writer used throughout the pipeline.
- `Buf` and helper accessors: accumulate byte buffers, buffer views, and accessor metadata in a single contiguous blob.
- `build_textures`: prepare both atlases, dilate edges, upscale twice via Lanczos, apply unsharp masking, derive tangent-space normals from high-passed DETAIL only, and pack AO/roughness/metallic into one ORM channel.
- `build_model`: merge 12 meshes, remap U channels into atlas halves, normalize normals, bake a metric 1.8 m scale about the feet, update every joint bind inverse, and emit one mesh with a single material and animations copied verbatim.
- `main`: coordinate pipeline execution, write PNGs, and log diagnostics.
- `render_preview.py`: spins up a local HTTP server and a headless Playwright Chromium instance with SwiftShader software WebGL to capture before and after renders.
- `verify.py`: asserts UV color consistency, vertex-level skinned pose equality under scale, metric placement, and output structure.

**Section sources**
- [build.py:1-496](../../../art/models/santa-chooty/build.py#L1-L496)
- [render_preview.py:1-158](../../../art/models/santa-chooty/render_preview.py#L1-L158)
- [verify.py:1-238](../../../art/models/santa-chooty/verify.py#L1-L238)

## Architecture Overview
```mermaid
flowchart TD
    Start(["Build entry"]) --> Tex["Read 00_CHOOTYSANTA.png<br/>and 01_CHOOTYSANTA_add.png"]
    Tex --> Dilate["Edge-dilated fill for unused black areas"]
    Dilate --> Upscale["2× Lanczos upscale per atlas"]
    Upscale --> Sharpen["UnsharpMask radius=1.2,<br/>percent=45, threshold=3"]
    Sharpen --> Normals["DETIAL → Gaussian blur → subtract → clip ±0.25<br/>Sobel dx/dy → strength 0.8 → normalize"]
    Normals --> ORM["Gaussian-blur height for cavities<br/>AO 0.85..1.0, saturation roughness 0.2..1.0,<br/>brass detection metallic"]
    ORM --> Merge["Load ../chootysanta_rfdb.glb<br/>and read POSITION/NORMAL/TEXCOORD_0/<br/>JOINTS_0/WEIGHTS_0/indices per mesh"]
    Merge --> Remap["Remap TEXCOORD_0.U into left/right atlas halves"]
    Remap --> Norm2["Normalize normals"]
    Norm2 --> Bake["Metric bake: scale = 1.8 / height,<br/>centre XZ mid-point, y=0 at foot min"]
    Bake --> Skin["Recompute inverse bind matrices<br/>for the uniformly scaled rig root"]
    Skin --> Pack["Write santa-chooty-basecolor.png,<br/>normal.png, orm.png"]
    Pack --> Emit["Write santa-chooty.glb"]
    Emit --> Verify(["Verify and preview runs"])
```

**Diagram sources**
- [build.py:1-496](../../../art/models/santa-chooty/build.py#L1-L496)

## Detailed Component Analysis

### GLB Parsing Helpers
The pipeline uses its own small GLTF loader rather than a full decoder. `read_glb` verifies the magic bytes and version, iterates chunk records, decodes the JSON object when present, and keeps the binary payload untouched. `read_accessor` resolves each accessor's view offset, stride, component type, and count, then returns a NumPy array shaped by the component type — VEC2, VEC3, MAT4, or SCALAR mapped by the `NCOMP` table.

Key points for maintainers:
- `CT` maps numeric GLB component codes (`FLOAT`, `UNSIGNED_INT`, `UNSIGNED_SHORT`, `UNSIGNED_BYTE`, `SHORT`) onto NumPy dtypes and sizes.
- `NCOMP` maps accessor type strings such as `VEC3` or `MAT4` into element size.
- `read_accessor` computes strides carefully; explicit `byteStride` is preferred, otherwise it falls back to `n * itemsize`.
- `_json_default` serializes NumPy scalars and arrays into JSON values accepted by `write_glb`.
- `write_glb` pads both JSON and binary parts to four bytes, re-emits the header, and writes one chunk each for JSON and binary blocks.

Practical consequence: wrong component types produce shape mismatches or out-of-range reads during later operations, so verify failures often start here when inputs change format.

**Section sources**
- [build.py:33-118](../../../art/models/santa-chooty/build.py#L33-L118)

### Texture Preparation
`build_textures` performs the following steps:

1. Open `00_CHOOTYSANTA.png` (fur atlas) and `01_CHOOTYSANTA_add.png` (suit atlas) as float RGB in `[0,1]`.
2. Treat the black region of the fur atlas as empty space — pixels whose luminance is below `0.03`. Grow known pixels outward over three iterations using `dilate_fill`, so unknown neighbors are filled by weighted interpolation. This prevents the subsequent upscale from bleeding dark halos along the rim.
3. Resize each atlas by 2× using Lanczos; the 512×1024 source becomes `up × up` per half.
4. Concatenate the upscaled atlas pair horizontally into a single sheet, then apply `UnsharpMask(radius=1.2, percent=45, threshold=3)` to tighten edge definition.
5. Convert the packed sheet to sRGB-linear using the standard gamma branch (`lin = where(atlas <= 0.04045, ...)`), take its luminance, blur it for `broad`, and keep `detail = clip(height - broad, -0.25, 0.25)`.
6. Add tiny periodic noise so gradients have no perfectly flat regions.
7. Derive tangent-space OpenGL green-up normals from the detail only, never from ALBEDO, because the albedo already has baked lighting and occlusion; deriving normals directly from albedo would relight baked shadows and muddy the model. The Sobel operator produces `dx`, `dy`, combined into `[-dx·0.8, dy·0.8, 1]`, normalized and packed into `(0,1)` range.
8. Derive ORM: blur height again at a larger radius for cavities, clamp occlusion to `0.85..1.0`; compute surface saturation for roughness clamped to `0.2..1.0`; detect brass by red/green/blue thresholds plus saturation for metallic.

This produces exactly three PNGs: basecolor (the sharpened atlas sheet), normal, and ORM. Note that ORM stores OCCLUSION in R, ROUGHNESS in G, METALLIC in B.

```mermaid
flowchart TD
    A0["Source 00_CHOOTYSANTA.png<br/>and 01_CHOOTYSANTA_add.png"] --> M1["Split by LUMA > 0.03"]
    M1 --> D1["Dilate known content into black margins"]
    D1 --> S1["Lanczos 2× resize"]
    S1 --> P1["Horizontal concat to atlas sheet"]
    P1 --> US["UnsharpMask r=1.2, pct=45, th=3"]
    US --> G1["Gamma → luminance → blur → subtract detail"]
    G1 --> N1["Detail + noise → Sobel dx/dy<br/>→ strength 0.8 → normalize"]
    N1 --> O1["Green-up tangent normal"]
    G1 --> CAV["Gaussian blur height for cavities"]
    CAV --> ORMAO["AO clipped 0.85..1.0"]
    US --> SURF["Saturation → roughness clipped 0.2..1.0"]
    SURF --> BRASS["Brass detection for metallic"]
    BRASS --> ORM["R=AO, G=roughness, B=metallic"]
    O1 --> OUTNORM["santa-chooty-normal.png"]
    US --> OUTBASE["santa-chooty-basecolor.png"]
    ORM --> OUTORM["santa-chooty-orm.png"]
```

**Diagram sources**
- [build.py:120-214](../../../art/models/santa-chooty/build.py#L120-L214)

Important design notes:
- The normal map comes only from surface detail height. Any broad brightness variation in the atlas belongs to lighting and must not become geometry.
- Noise is added after detail extraction to avoid perfectly flat gradients.
- ORM values are deliberately constrained; roughness stays inside a safe range and AO never drops below the minimum needed to keep the character bright.

**Section sources**
- [build.py:120-214](../../../art/models/santa-chooty/build.py#L1-L214)

### Model Processing and Metric Baking
`build_model` executes the geometry work:

- It deduplicates source buffer views and accessors through local mapping tables and copies them into the new `Buf`.
- It reads `POSITION`, `NORMAL`, `TEXCOORD_0`, `JOINTS_0`, `WEIGHTS_0`, and indices for each of the 12 input mesh primitives.
- It determines which source image each primitive references through `materials[i].pbrMetallicRoughness.baseColorTexture.index` and the corresponding texture's source. Both source atlases are stitched side-by-side into one horizontal sheet: the fur atlas goes to the left half, the suit atlas to the right half, so every U must be remapped — multiply by 0.5 for the first atlas, or `* 0.5 + 0.5` for the second atlas. Leaving the fur atlas untouched would spread its meshes across the whole sheet and pull coat colours onto the fur.
- It replaces non-finite or very short normals (length below `1e-6`) with `(0,1,0)` before dividing by length so the final normals are unit length.
- It concatenates positions, normals, UVs, joints, weights, and shifted index ranges into one mesh, tracking a running vertex `base` offset.
- It computes the bounding box, calculates `scale = target_height / (maxY - minY)` where `target_height` defaults to `TARGET_HEIGHT = 1.8` metres, centers X and Z about their midpoint, moves feet to `y = 0` by zeroing `centre[1] = lo[1]`, and multiplies all vertices by the uniform scale.
- It finds the skeleton root among scene roots — the first root node that carries children — and scales only that node's translation and scale so every joint below it retains its authored local transform. Animated bones remain unchanged; only the rigid-root transform absorbs the metric shift.
- It recomputes inverse bind matrices for the scaled rig. Keeping glTF's stored column-major order, the linear part is divided by scale and translations become `lin @ centre + tra`. The resulting matrix block is written back into the transposed storage layout expected by glTF skins.
- It emits one mesh named `SantaChooty`, one material named `SantaChooty` with opaque alpha, one skin referencing the exact source joint list, three PNG-backed images plus one sampler, and the complete animation set copied verbatim with samplers and channels retained.

The module docstring records why baking was chosen: Three.js multiplies the vertex by `bindMatrix` *before* applying bone matrices, so any common parent transform ends up inside the deformation and the skin collapses. Keeping the skinned mesh node at identity, exactly like the source file, and putting the metric transform on the skeleton root preserves the exact deformation of the original rig.

```mermaid
flowchart TD
    S2["12 mesh primitives"] --> R1["Read positions, normals,<br/>UV, joints, weights, indices"]
    R1 --> T1["Remap TEXCOORD_0.U<br/>into left/right atlas halves"]
    T1 --> N1["Replace broken normals and<br/>normalize to unit length"]
    N1 --> C2["Concatenate into single mesh"]
    C2 --> B2["Compute bounds;<br/>scale = 1.8 / height"]
    B2 --> P2["Translate so feet reach y=0<br/>and center X/Z"]
    P2 --> U2["Scale skeleton root only"]
    U2 --> M2["Recompute IBM for scaled rig root"]
    M2 --> W2["Emit single mesh, material, skin,<br/>three images, one sampler, animations"]
```

**Diagram sources**
- [build.py:216-400](../../../art/models/santa-chooty/build.py#L216-L400)

**Section sources**
- [build.py:216-400](../../../art/models/santa-chooty/build.py#L216-L400)

### GLB Writeback
After textures are prepared, `main` calls `png_bytes` for each channel and writes the three loose PNG files beside the script. It then loads the source GLB, calls `build_model`, and passes the constructed glTF dictionary plus the accumulated binary buffer to `write_glb`. Diagnostics printed include:
- atlas width and height,
- total binary bytes and combined compressed PNG size,
- applied scale and centre,
- bounding box bounds and computed height,
- number of nodes, meshes, materials, and animations,
- scene root nodes and the discovered skeleton root children (used to list the skeleton's child IDs for quick verification).

These values are the primary quick-check indicators when an artist resizes atlases or changes texture names.

**Section sources**
- [build.py:402-496](../../../art/models/santa-chooty/build.py#L402-L496)

### Preview Rendering Script
`render_preview.py` captures rendered previews without installing a local graphics stack:

- Starts an `http.server.SimpleHTTPRequestHandler` rooted at `MODELS = art/models`, serving on `127.0.0.1:8771`.
- Generates an HTML page loading Google's `model-viewer@4.4.0` module with camera controls, eager loading, and `environment-image="neutral"`.
- Launches a Playwright Chromium instance configured with `--use-angle=swiftshader` and `--enable-unsafe-swiftshader` so rendering works without hardware acceleration.
- Defines jobs that load either the original `chootysanta_rfdb.glb` or `santa-chooty/santa-chooty.glb` at different orbit distances and optional autoplay animations (`CHOOTYSANTA_PEACEIDLE_02_00` and `CHOOTYSANTA_WARDIE_01_00`).
- Waits until `document.getElementById('mv').loaded` becomes true, sets `cameraOrbit`, optionally calls `jumpCameraToGoal`, waits briefly for frame composition, and saves a screenshot.
- Adds colored title labels via `label()` and merges the original and rebuilt snapshots into `preview-compare-fixed.png`.

Orbit distances differ between the original (~16.8 source units, distance ~2.5 m) and the baked asset (1.8 metres, distance ~0.27 m). Animation jobs include the proper `autoplay` fragment only where needed. The script retries navigation and loading up to three times with exponential-friendly timeouts.

**Section sources**
- [render_preview.py:1-158](../../../art/models/santa-chooty/render_preview.py#L1-L158)

### Verification Assertions
`verify.py` dynamically imports `build.py` by module spec so assertions can reuse `read_glb`, `read_accessor`, and `sample_anim` without starting the build process itself, then compares the original GLB against the rebuilt one:

1. **UV color sampling**: for each original mesh, sample its source atlas using the original UVs, then sample the generated `santa-chooty-basecolor.png` using the rebuilt mesh's UVs, accounting for the atlas half shift. Mean difference, p95, maximum, and worst mesh name are reported. Acceptance is `mean < 12.0`.
2. **Skinned pose accuracy**: world positions are evaluated at rest plus several keyframes across idle and attack animations (`CHOOTYSANTA_PEACEIDLE_02_00`, `CHOOTYSANTA_WARDIE_01_00`, `CHOOTYSANTA_WARATTACK_01_00`). Rebuilt positions are divided by the scale matching the original's target-height formula so they agree within roughly 1 mm. Skinning uses reconstructed global transforms, inverse bind matrices, and per-vertex weights.
3. **Metrics**: rebuilt mesh height equals `TARGET_HEIGHT` within `1e-4`, minimum Y is near zero, and X/Z centers sum to zero.
4. **Structure**: exactly one mesh, one material, identical animation count, identical bone joint list, and exactly three textures.

Failures print context details and return exit code 1, which makes continuous integration straightforward. Success returns code 0.

The script also needs the loose `santa-chooty-basecolor.png` next to the build script so UV checks can sample the generated atlas layout.

**Section sources**
- [verify.py:1-238](../../../art/models/santa-chooty/verify.py#L1-L238)

## Dependency Analysis
```mermaid
graph LR
    SRC_GLB["../chootysanta_rfdb.glb"] --> BUILD["build.py"]
    SRC_TEX["../chootysanta-textures/*.png"] --> BUILD
    BUILD --> BASE["./santa-chooty-basecolor.png"]
    BUILD --> NORM["./santa-chooty-normal.png"]
    BUILD --> ORM["./santa-chooty-orm.png"]
    BUILD --> GLB_OUT["./santa-chooty.glb"]
    PREVIEW["render_preview.py"] --> GLB_OUT
    PREVIEW --> SRC_GLB
    VERIFY["verify.py"] --> GLB_OUT
    VERIFY --> SRC_GLB
    VERIFY --> SRC_TEX
```

External runtime dependencies visible in the scripts:
- Python standard library (`struct`, `json`, `http.server`, `threading`, `socketserver`, `urllib.parse`, `importlib.util`, `io`, `functools`, `sys`).
- NumPy for array math.
- Pillow (`Image`, `ImageFilter`) for reading, resizing, filtering, and saving images.
- Playwright with synced API and Chromium executable managed by Playwright, plus SwiftShader software WebGL for preview rendering.

No circular dependency exists between the three scripts. `verify.py` dynamically imports `build.py` by path rather than importing it normally, avoiding repeated process startup overhead during assertions.

**Diagram sources**
- [build.py:1-496](../../../art/models/santa-chooty/build.py#L1-L496)
- [render_preview.py:1-158](../../../art/models/santa-chooty/render_preview.py#L1-L158)
- [verify.py:1-238](../../../art/models/santa-chooty/verify.py#L1-L238)

## Performance Considerations
- The entire model assembly operates in RAM on NumPy arrays; peak memory is proportional to the summed vertex count across all 12 meshes plus the resized atlas images.
- `dilate_fill` performs nine-image rolling accumulations per iteration, growing known pixels outward while weighting contributions only from valid neighbours. Increasing iterations scales linearly with iteration count and adds constant-factor image passes.
- Two Lanczos upscales generate intermediate PNGs internally through `to_image`; writing them to disk is unnecessary because they are produced in memory before unsharp masking and final save.
- Merging avoids multiple draw calls and consolidates state, reducing driver overhead at load and render time.
- ORM computation derives AO and roughness from filtered height maps and simple saturation thresholds, but does not perform expensive ray queries or environment integrations.

Practical guidance:
- Keep source atlas resolution reasonable; the script doubles it automatically, so extremely large source PNGs increase memory use disproportionately.
- Only regenerate the whole pipeline when either the GLB or atlas images change. Local atlas edits do not require re-running model merging unless UVs were manually edited outside the automated half-mapping logic.

## Troubleshooting Guide

### Mismatched Atlas Layout
Symptom: colors appear shifted or coat shading appears on fur edges; verification UV mean difference spikes for many meshes.

Causes and fixes:
- An atlas PNG was renamed or replaced without respecting `00_CHOOTYSANTA.png` and `01_CHOOTYSANTA_add.png`.
- One atlas is no longer square, causing the hardcoded horizontal split to misalign.
- A new material refers to an unexpected texture index, breaking the atlas-half selection.

Resolution:
- Confirm source atlas dimensions equal and named exactly as expected by `build_textures`.
- Ensure the second atlas occupies the logical "right" slot implied by `source_image == 1`.
- Inspect `atlas : width x height` in build logs.

**Section sources**
- [build.py:120-214](../../../art/models/santa-chooty/build.py#L120-L214)
- [build.py:240-265](../../../art/models/santa-chooty/build.py#L240-L265)
- [verify.py:203-226](../../../art/models/santa-chooty/verify.py#L203-L226)

### Non-unit Normals
Symptom: smooth shading breaks, faces look faceted, or lighting highlights jump across seams.

Causes and fixes:
- Manual edits created zero-length normals.
- A later preprocessing step changed component types or order without preserving length normalization.

Resolution:
- The pipeline replaces zero-length normals with `(0,1,0)` and normalizes every remaining vector. If normals still misbehave, confirm the original GLB's `NORMAL` accessor uses `FLOAT` VEC3 data.
- Re-run `verify.py`; although it does not assert normal length explicitly, metric checks will expose position problems caused by malformed data.

**Section sources**
- [build.py:270-282](../../../art/models/santa-chooty/build.py#L270-L282)

### Wrong Component Types Causing Decode Errors
Symptom: decoding fails, shapes look transposed, or downstream assertions raise dimension errors.

Common sources:
- Source accessor changed to `UNSIGNED_SHORT` or another variant while `read_accessor` relies on its component-type table.
- Missing `byteStride` combined with a mixed-accessor buffer layout.

Resolution:
- Check the `CT` component type table and confirm `accessor.componentType` remains one of the recognized codes.
- Add temporary logging around `read_accessor`'s `stride` and `count` fields when investigating a specific accessor failure.
- Regenerate loose PNGs and rerun the build; the pipeline only touches data through `read_accessor`, so fixing the source GLB restores determinism.

**Section sources**
- [build.py:33-118](../../../art/models/santa-chooty/build.py#L33-L118)

### Preview Render Fails to Load Model
Symptom: screenshots are blank or timing out.

Likely causes:
- Model viewer did not finish loading textures.
- Software WebGL path failed to initialize.
- Port `8771` conflict or stale Python HTTP server process.
- Playwright Chromium executable path mismatch.

Resolution:
- Wait longer than the built-in `model-viewer.loaded` loop timeout.
- Confirm Playwright and Chromium exist at the assumed path or configure an executable override.
- Kill leftover processes on port `8771`, then re-run `render_preview.py`.
- Check that `santa-chooty.glb` actually exists before previewing.

**Section sources**
- [render_preview.py:60-158](../../../art/models/santa-chooty/render_preview.py#L60-L158)

### Verify Failures Interpretation
- **UV color mismatch**: inspect the reported "worst mesh" name and difference statistics. Start from atlas PNG quality rather than geometry.
- **Skinning error exceeds `1e-3`**: indicates incorrect metric scaling or altered skeleton root transforms. Validate that the skeleton root is preserved and only receives the uniform transform.
- **Height or foot position failure**: means the bounding box calculation or the `centre[1] = lo[1]` expectation does not match expectations. Recheck whether any extra padding was appended to vertex positions.
- **Consolidation failure**: more than one mesh or material indicates the merge stage received duplicate or additional primitives.
- **Animation count mismatch**: source animations were removed or duplicated. Animations are copied verbatim except for accessor remapping, so the count should stay stable.
- **Bone list mismatch**: `joints` was reordered or replaced. Skinning requires the exact source joint ID sequence.

**Section sources**
- [verify.py:15-238](../../../art/models/santa-chooty/verify.py#L15-L238)

## Artist Workflow

1. Edit source textures in `art/models/chootysanta-textures`. Preserve naming:
   - `00_CHOOTYSANTA.png` for the fur atlas.
   - `01_CHOOTYSANTA_add.png` for the suit atlas.
2. Run the build from `art/models/santa-chooty`:
   - `python build.py`
   - Optional positional arguments allow changing the profile (`pbr` or non-PBR), the output filename, and the target height. Default height is `1.8` metres.
   - Review console diagnostics for atlas size, scale, centre, and structural counts.
3. Compare visual results:
   - Run `python render_preview.py`.
   - Open `preview-compare-fixed.png` in an image editor.
   - Inspect idle and war previews separately if needed.
4. Validate programmatically:
   - Run `python verify.py`.
   - Treat a non-zero exit code as a build rejection.
5. Iterate:
   - Fix atlas blending or geometry edits based on verification detail.
   - Avoid manual vertex edits that bypass the metric baking formula unless you also understand the skeleton-root scale relationship.
   - After changing GLB topology or material layout, rerun both preview and verification.

Common pitfalls to remember during iteration:
- Do not assume the exported model is centered at origin; the pipeline computes its own center and anchors feet.
- Do not add unrelated padding around atlas artwork; only the documented black region is treated as empty and dilated.
- Keep the skin's joint list unchanged even if mesh order changes.
- Keep basecolor, normal, and ORM tightly coupled; changing one atlas's aspect ratio affects the other two implicitly.

**Section sources**
- [build.py:402-496](../../../art/models/santa-chooty/build.py#L402-L496)
- [render_preview.py:1-158](../../../art/models/santa-chooty/render_preview.py#L1-L158)
- [verify.py:1-238](../../../art/models/santa-chooty/verify.py#L1-L238)

## Conclusion
The Santa Chooty pipeline turns a multi-mesh, atlas-packed RFDB export into a lean game asset with predictable metrics and consistent shading behavior. Its most important architectural statement is baked uniform scale anchored at the skeleton root, explicitly chosen because Three.js pre-multiplies vertices by `bindMatrix`, making a wrapper transform destructive to the deformed skin. Texture preparation isolates genuine geometry detail from baked lighting, producing tangent-space normals and conservative ORM values. The preview script gives artists immediate visual feedback, while the verifier enforces UV correctness, pose equivalence under scale, exact metric placement, and structural invariants. Maintaining these invariants allows the model to be edited safely without reintroducing draw-call inflation or deformation bugs.