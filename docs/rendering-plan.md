# Rendering Plan: ASCII and Pixel Art (draft)

Status: draft, nothing implemented yet. Applies to the v0.1 mock-up (`835a55a`).

## 1. Where we start

The current code already keeps rendering separate from the simulation:

- `sim.js` produces **line skeletons** in world space: `fish.skeleton()` → `{ id, color, lines[{kind, pts}], eye, head }`, `seaweed.skeleton()` → `{ id, lines }`. `kind` is one of `spine | rib | head | fin | tail | stem | leaf`.
- `render.js` projects them per glass face (`makeProjector`) and strokes them with Canvas2D (`drawView`).

So ASCII and pixel art are just **new backends**. The sim, physics, taps and tests stay as they are. The work is: (1) put a clean seam between "what is on this face" and "how it is drawn", then (2) write a backend for each style.

```mermaid
flowchart LR
  SIM["sim.js (world, polylines)"] --> SCENE["scene.js: buildFaceScene(sim, face)"]
  SCENE --> VEC["vector backend (current look, debug)"]
  SCENE --> RASTER["raster.js (grid, z-buffer, lines, fills)"]
  RASTER --> ASCII["ascii backend: glyph grid"]
  RASTER --> PIXEL["pixel backend: palette framebuffer"]
  ASCII --> OUT1["browser pre/canvas, Node terminal, screen"]
  PIXEL --> OUT2["low-res canvas upscaled, screen framebuffer"]
```

## 2. Shared groundwork (do this first, whichever style wins)

### R0. Render seam (no visual change)

1. Split `render.js`:
   - `layout.js`: `layoutViews`, `hitTest` (unchanged).
   - `scene.js`: `buildFaceScene(sim, face, opts)` returns a depth-sorted list of primitives in **face space** (u, v in world units, depth 0..1):
     `{ type: 'fish'|'weed'|'tank'|'gravel'|'ripple', id, species, tier, color, depth, lines, eye, head, view }`.
   - `backends/vector.js`: today's Canvas2D drawing, reading the scene.
2. Backend interface:
   ```js
   backend.createTarget(face, screenProfile)   // canvas, char grid or framebuffer
   backend.drawFace(target, scene, opts)
   backend.present(target, ctx, rect)          // browser preview only
   ```
3. Add a style switch to the mock-up (`V` key: vector / ascii / pixel).
4. **Sim additions** (needed by sprite-based styles): expose in `skeleton()` the frame vectors `fwd`, `up`, `side`, the tail phase, `speciesId` and `tier`. Today only polylines, eye and head are returned.
5. Split species data: physics numbers stay in `SPECIES`; looks go in a separate `LOOKS[speciesId][style]` table so art never touches physics.

Done when: `npm test` passes and the vector output looks exactly the same.

### R1. Pure-JS raster core (`src/raster.js`, no DOM)

- `Grid(w, h)` holding `value` + `zbuf` + `id` per cell (cell = character or pixel).
- Bresenham line, thick line, filled polygon, circle/ring, sprite blit with a transparent key and depth test.
- Same code runs in the browser, in Node tests, and is small enough to port to the phase-2 controller.
- Gives **golden-file tests**: seeded sim → step N frames → render one face → compare text (ASCII) or hash (pixel).

### Shared problem: 5 views of one fish

Every fish is seen from 5 directions at once, including head-on and from the top. Vector and procedural styles get this for free from the 3D skeleton. **Sprite styles have to pick a view per face**:

```js
const d = faceDelta(face, fish.fwd);           // (du, dv, dd) via worldToFace
// side faces
if (Math.abs(d.dd) < 0.4)      view = 'side';     // mirror if du < 0
else if (Math.abs(d.dd) < 0.85) view = 'three_quarter';
else view = d.dd < 0 ? 'head_on' : 'tail_on';  // dd < 0: swimming toward this glass
// top face
view = 'top'; dir8 = Math.round(Math.atan2(d.dv, d.du) / (Math.PI / 4)) & 7;
```

Sprite count per species is roughly: 4 side views + top (2 drawn, the rest by mirroring / 90° turns) × 4 tail frames × 2-3 depth sizes ≈ **50-70 cells**. That cost is why section 5 offers voxel models as an alternative for the fancy tiers.

## 3. Resolution and screen fit

Physical aspects: front/back 3:2, left/right 3:4, top 2:1 (tank 60 × 40 × 30).

| Face | Pixel art at 4 px/cm | ×2 on screen | ASCII at 1 col/cm, 2 cm/row | ASCII at 2 col/cm, 1 cm/row |
|---|---|---|---|---|
| Front / back | 240 × 160 | 480 × 320 | 60 × 20 chars | 120 × 40 chars |
| Left / right | 120 × 160 | 240 × 320 | 30 × 20 | 60 × 40 |
| Top | 240 × 120 | 480 × 240 | 60 × 15 | 120 × 30 |

- 480 × 320 and 240 × 320 are common small SPI LCD sizes. The top face (2:1) needs either a 480 × 240 crop of a 480 × 320 / 480 × 272 panel or a different scale.
- Character cells are about 1:2 (w:h), hence the 2 cm/row in the ASCII columns. With an 8 × 16 font, 60 × 20 chars fills exactly 480 × 320.
- At 1 col/cm the 7 cm fry is 7 characters wide. The classic `><((('>` is 7 characters, which fits.
- Put all of this in one `screenProfile` per face (`{ cols, rows }` or `{ w, h, scale }`) so hardware can override it.

## 4. Path A: ASCII art

### A1. Procedural glyph rasterizer (cheapest, matches the "bone fry" look)

1. Project the skeleton polylines into the face's character grid (u → col, v → row, with aspect correction).
2. Choose each glyph from the on-screen slope of its segment (after aspect correction):
   `|θ| < 22.5° → '-'`, `22.5-67.5° → '/' or '\'`, `> 67.5° → '|'`.
3. Override glyphs by `kind`: spine `=`, rib `:` or `|`, head `<` or `>` by facing, fins `^` / `v`, tail `{` / `}` / `<`, eye `o` or `°`.
4. Use the per-cell z-buffer for occlusion. Nearer primitives win a cell.
5. Seaweed: stem `|` `(` `)` by slope, leaves `,` `'` `~`. Gravel: `.` `,` `:` on the bottom row. Water surface: `~` row. Ripples: expanding rings of `.` → `o` → `O` → `.`.

### A2. ASCII sprites (needed for the fancy tiers)

- Fish identity comes from hand-made sprites chosen by the view-selection rule in section 2, with a color mask:
  ```text
  [fry.side.near]          # facing right; mirrored automatically
  art:  ><((('>
  mask: 1122223            # palette slots: 1 tail, 2 body, 3 head
  [fry.side.mid]
  art:  ><(>
  [fry.side.far]
  art:  ><>
  ```
- Mirroring needs a glyph swap table: `< ↔ >`, `( ↔ )`, `/ ↔ \`, `{ ↔ }`, `[ ↔ ]`.
- Tail animation: swap the tail glyphs per frame (`><` / `=<` / `}<`), using the sim's tail phase.
- Seaweed, tank and ripples stay procedural (A1).

### Depth, color, motion

- Depth: per-cell foreground color fading toward the water color, plus smaller sprite sizes (near/mid/far) when perspective is on. Optionally a density ramp `@%#*+=-:. ` for far objects.
- Color: 16 or 256-color ANSI in the terminal, CSS colors per span or `fillText` on canvas in the browser.
- Motion snaps to whole cells, so slow fish move in steps. That is fine for this look. Smoothing can come later with half-block characters (`▀ ▄`) if wanted.

### Outputs

- Browser: one `<pre>` per face, or `fillText` to the existing canvas with a monospace font.
- **Node terminal mode** (`npm run ascii`): the sim already runs in Node, so a 5-panel ANSI terminal tank costs about one script.
- Hardware: blit from a glyph atlas into the screen framebuffer (cheap tile renderer).

## 5. Path B: Pixel art

### Core rules

- Draw each face into a **low-res framebuffer** at its native size (section 3). Upscale by a whole number with `imageSmoothingEnabled = false`. No anti-aliasing, no alpha blending.
- Fixed small palette (16-32 colors) in `palettes/<name>.json`. Each species color becomes a 3-4 step ramp (outline, shadow, body, highlight) instead of one hex color.
- Depth fade: swap to darker ramp steps toward the water color, plus ordered (Bayer 4 × 4) dithering instead of `globalAlpha`.
- Positions round to whole pixels. At 4 px/cm a cruising fish (5 cm/s) moves about 20 px/s, so motion stays smooth.

### B1. Procedural pixel fish (works for tier 0 and seaweed)

- Fill the body polygon built from the rib endpoints (top and bottom outline) along the spine, then add a 1 px dark outline pass and a 1 px eye.
- Fins and tail as filled triangles. Seaweed as 1-2 px stems with leaf pixels.
- Every view (side, head-on, top) comes from the 3D skeleton automatically.

### B2. Sprite sheets (best look, high authoring cost)

- One sheet per species: views (`side`, `three_quarter`, `head_on`, `tail_on`, `top_e`, `top_ne`) × 4 tail frames × LOD (`near`, `mid`, `far`).
- Mirroring and 90° turns are lossless in pixel art, so 8 top directions need only 2 drawn.
- Frame index = `floor(tailPhase / 2π × frames)`. Depth picks the LOD instead of free scaling, which would break the pixel grid.
- Source format: Aseprite + exported indexed PNG plus a JSON atlas, **or** text grids for small sprites:
  ```text
  palette: . clear  a outline  b body  c belly  e eye
  ....aaaa....
  ..aabbbbaa.a
  .abbbbebbbaa
  ..accccca..a
  ....aaaa....
  ```

### B3. Voxel models (good fit for 5 views)

- Build each fancy species as a small voxel model (for example 24 × 8 × 10, MagicaVoxel `.vox`). Bend it along the sim spine and render it per face at native resolution with palette lighting.
- Draw it once, and every face and every angle comes out the same, including top and head-on. This avoids the 50-70 sprite cells per species.
- Costs more CPU than sprites. Check against the phase-2 controller budget before choosing it.

### Outputs

- Browser: one offscreen canvas per face → `drawImage` scaled into its `rect` in the mock-up.
- Hardware: the framebuffer goes straight to the screen (RGB565). Five faces at 4 px/cm ≈ 134 k px per frame, a modest load.

## 6. How the two styles compare

| | ASCII procedural | ASCII sprites | Pixel procedural | Pixel sprites | Pixel voxel |
|---|---|---|---|---|---|
| Art effort | none | low | none | high | medium |
| Handles 5 views | yes | view picking | yes | view picking | yes |
| Fancy-tier appeal | low | medium | medium | high | high |
| Runtime cost | very low | very low | low | very low | medium |
| Golden-file testable | text diff | text diff | hash | hash | hash |
| Terminal mode | yes | yes | no | no | no |

**Suggested order:** R0 → R1 → A1 (fast, testable, adds a terminal mode) → B1 → then B2 or B3 for the fancy tiers. Keep the vector backend as the debug view. The idle progression could also unlock styles (bone ASCII → pixel), as a game-design option.

## 7. Milestones

| Step | Deliverable | Done when |
|---|---|---|
| R0 | scene/backend seam, `V` style switch, sim exposes fwd/up/phase/species | tests pass, vector output unchanged |
| R1 | `raster.js` + tests | lines, fills, z-buffer, blit covered by unit tests |
| A1 | procedural ASCII backend, browser view, `npm run ascii` | 5 faces readable, golden text snapshot test |
| A2 | ASCII sprite format + loader + view picking + mirroring | fry shows correct view on all 5 faces |
| B1 | palette + procedural pixel backend + dithered depth | integer-scaled faces, snapshot hash test |
| B2 / B3 | sprite atlas loader **or** voxel renderer | one fancy species on all 5 faces |
| R4 | `screenProfile` per physical screen, perf check on target controller | 5 faces at target fps on hardware |

## 8. Asset storage (Method in the Cloud, Data at Local)

- **Repo (method):** backends, raster core, sprite/atlas *loaders*, format specs, palettes as small JSON, and a tiny set of placeholder text sprites used by tests.
- **`DATA_ROOT` (data):** authored art sources and exports (`.aseprite`, `.png` sheets, `.vox`), resolved via `--data-dir` → `FISHTANK_DATA_DIR` → `~/.config/fish-tank/config.json`.
  ```text
  DATA_ROOT/
    art/ascii/<species>.txt
    art/pixel/<species>.aseprite, <species>.png, <species>.json
    art/voxel/<species>.vox
    output/atlases/          # packed atlases built from art/
  ```
- Final shipping will need a packaging step that bundles atlases from `DATA_ROOT/output` into the device image.

## 9. Open decisions

1. **Final look:** one style for the product, or switchable / unlocked by progression?
2. **Fancy-tier art:** hand-drawn sprites (B2) or voxel models (B3)?
3. **Art storage:** are small text sprites OK in the repo, or should *all* art, text included, live in `DATA_ROOT`?
4. **Target screens:** confirm panel resolutions (for example 480 × 320 front/back, 240 × 320 sides, top TBD) to fix px/cm and the ASCII grid.
