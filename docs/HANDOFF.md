# Handoff: Desktop Fish Tank

Last updated: 2026-11-23

## 1. Project goal / 项目目标

An idle / incremental desktop fish tank. Fish species and count grow from small and plain to large and fancy. The environment grows from bare to enriched.
The final product is a physical tank with 5 displays, one per glass face: front, left, right, back, top.

Phases:

1. Software mock-up: in progress, v0.1 done.
2. Hardware build-up: not started.
3. Final product shipping: not started.

Note: the original brief listed four views (front, left, back, top) but asked for 5 displays. Right was added as the 5th display. Confirm with the owner if a different 5th view (e.g. bottom) was intended.

## 2. Original request (mock-up phase) / 原始需求

- Draw fish with simple lines or ASCII. These lines become the skeleton ("bone") of the final fish art.
- Show 5 screens, one per tank view.
- Start with 1-2 seaweed and 1-2 fish to test the basic physics engine.
- Fish only swim inside the tank.
- Fish avoid running into the walls.
- Fish react to tapping. Mouse click simulates tapping; the hardware will have a tap sensor.

All of the above are implemented in v0.1.

## 3. Git status / Git 状态

- Repository: `ouyehmeow/fish_tank`
- Working branch: `claude/intelligent-cerf-5ydlkc` (pushed, tracks origin)
- No pull request has been opened.
- Commits (oldest first):
  - `835a55a` Software mock-up v0.1: 5-view fish tank with line-skeleton fish (Claude session)
  - `a950c47` Docs: draft rendering plan for ASCII and pixel-art backends; add .gitignore and AGENTS.md (pushed from another tool, author "Antigravity", 2026-11-22)
  - `77608b3` Add handoff document (this session)
  - merge commit joining the two lines above, then this handoff update
- Working tree is clean after the final push.

Files:

- `index.html`: browser mock-up page. Opens directly, no build or dependencies.
- `src/sim.js`: simulation core with no browser dependency. Tank, fish, seaweed, taps, face coordinate maps. Runs in browser (`window.FishSim`) and Node (`require`). Deterministic per seed.
- `src/render.js`: projects the sim's polylines onto each glass face. `drawView()` draws one display.
- `src/main.js`: browser loop, input, buttons, keyboard shortcuts, HUD.
- `test/sim.test.js`: headless physics tests, run with `npm test`.
- `package.json`: only a `test` script, no dependencies.
- `README.md`: controls, coordinate table, physics summary, hardware notes.
- `docs/HANDOFF.md`: this document.
- `docs/rendering-plan.md`: draft (not implemented) plan for ASCII and pixel-art render backends. Proposes splitting `render.js` into `layout.js`, `scene.js` and `backends/*`, plus a DOM-free `raster.js`, with milestones and open decisions.
- `AGENTS.md`: repo rule "method in the repo, data at local". Code, tests, docs and small config templates are committed; art exports, media, datasets, runtime state and secrets stay in a local `DATA_ROOT` (`--data-dir` flag, then `FISHTANK_DATA_DIR`, then `~/.config/fish-tank/config.json`).
- `.gitignore`: excludes data and build outputs per `AGENTS.md`.

Live preview (private artifact owned by the repo owner): https://claude.ai/artifact/T1YYnMUQee66pUe7DCA2ZH
The preview is a copy of `index.html` with the doctype/head wrapper removed, plus the three `src/*.js` files. It is not updated automatically when the repo changes.

## 4. How to run / 运行方式

```bash
npm test
```

Open `index.html` in a browser for the mock-up.

Controls:

- Click a display: tap that glass. Shift+click: hard tap (strength 2).
- `F` / `Shift+F`: add / remove fish (max 8).
- `W` / `Shift+W`: add / remove seaweed (max 8).
- `P`: toggle perspective. `D`: debug overlay. `Space`: pause.
- `window.tank` in the browser console exposes the live sim.

## 5. Design decisions / 设计决定

Coordinates:

- Tank 60 (x, left to right) x 40 (y, floor to lid) x 30 (z, front to back). Water level 36. Units ~cm.
- Each face has coords (u, v) with u to the viewer's right and v up; depth is measured from that glass. See `worldToFace` / `faceToWorld` in `src/sim.js` and the table in `README.md`.
- The top view assumes the viewer stands at the front: back edge at the top of the screen.

Layout:

- Wide screens: unfolded-box net (top above front; left, front, right, back in a row).
- Narrow screens: 3 rows (top / left-front-right / back). The layout with the larger scale is picked.

Fish physics:

- Force-limited steering. The fish's intended heading drifts randomly, mostly horizontally. Pitch limited to about 40 degrees. Minimum speed 30% of cruise so fish never stall.
- Wall avoidance: quadratic push inside a 7-unit margin, sampled at the head and at a look-ahead point that reaches further at higher speed. The intended heading is rotated away from the wall, with a sideways slide for head-on approaches. A hard clamp at the glass is the last resort and is counted as "glass hits" in the HUD.
- Body: 7-joint follow-the-leader spine. Tail wave amplitude and frequency scale with speed. Drawn as spine, ribs, head wedge, dorsal fin, pectoral fins, forked tail.
- Species parameters live in the `SPECIES` table (`fry`, tier 0). Physics only reads these numbers, so new tiers are data additions.

Tap model:

- API: `tank.tapFace(face, u, v, strength)`, or `tapPoint(p, strength)` with a world point.
- Per-fish intensity falls off with distance. Intensity >= 0.35 triggers a startle: 40-120 ms delay, velocity kick, burst speed up to 26, panic decays over 1.3 s.
- After any tap, every fish becomes curious and approaches the tap point for 3-5 s. Far fish are only curious, not startled.
- Seaweed near the tap gets pushed.

Seaweed: Verlet rope rooted on the floor, buoyancy, slow current, pushed by passing fish.

Simulation runs at a fixed 1/120 s step; `update(frameDt)` accumulates real time.

## 6. Verified results / 已验证结果

From `npm test` (fixed seeds), all 6 tests pass:

- 20 min simulated with a random tap every 5 s: no fish or seaweed point leaves the tank.
- 10 min calm swimming, 2 fish: 0% of time within 1.5 units of glass, 0 glass hits.
- Single fish over 60 s: min speed 1.42, travelled about 239 units.
- Startle near front glass: peak speed 17.3 (cruise 5), distance to tap point 9.0 -> 15.7 within 0.5 s.
- Light far tap: curiosity without startle.
- Same seed gives identical results.

Browser check with Playwright (Chromium): no console errors at 1400x700 and 400x820, 60 fps, both layouts render.

## 7. Known limitations / 已知限制

- No game loop yet: no currency, growth, timers, saving, or offline progress.
- One species only (`fry`). The `tier` field is a placeholder.
- No fish-to-seaweed avoidance; fish pass through weeds (weeds get pushed).
- No feeding, schooling, or rest behavior.
- Fish do not roll when turning.
- On phone width the displays are small; fine for a mock-up only.
- The live preview artifact must be republished by hand after code changes.

## 8. Suggested next steps / 下一步

Software (phase 1 continued):

0. Decide on `docs/rendering-plan.md` (ASCII vs. pixel art) and do its step R0 (render seam refactor, no visual change) before adding new visuals.
1. Incremental game layer: currency, growth timers, offline progress, save/load (localStorage in browser, flash on hardware).
2. Fish tiers 1-3 in `SPECIES`: bigger body, longer fins, different swim style.
3. Feeding: tap or button drops food, fish forage.
4. Schooling for small species.
5. Environment tiers: rocks, plants, decorations, lighting.

Hardware (phase 2):

1. Choose screens. With the 60x40x30 tank, aspect ratios are 3:2 front/back, 3:4 left/right, 2:1 top. Scale the tank to match available panel sizes.
2. Tap sensing: piezo vs. accelerometer per panel. Minimum report: panel id + strength; position optional (fallback to panel center).
3. Controller: ESP32-S3 vs. RP2040 vs. a small Linux board. Decide whether to port `sim.js` to C/C++ or run JS (e.g. on a Linux board with a browser/Node).
4. Map `drawView(ctx, sim, face, fullScreenRect, scale, opts)` to one physical screen each; the sim runs once.

## 9. Open questions for the owner / 待确认问题

- Is the 5th display "right", or something else?
- Which art style from `docs/rendering-plan.md`: ASCII, pixel art, or keep vector lines?
- Target physical tank size and screen panels?
- What the idle loop should reward (time, taps, care actions)?
- Target platform for the final firmware?
