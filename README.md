# Desktop Fish Tank

An idle / incremental fish tank shown on 5 displays (front, left, right, back, top).
Fish species and count grow from small and plain to large and fancy; the environment grows from bare to enriched.

## Phases

1. Software mock-up (current): line-skeleton fish, 1-2 seaweed, 5 simulated displays, basic physics and tap reaction.
2. Hardware build-up: 5 physical screens on a box frame, one tap sensor per panel, embedded controller running the same simulation core.
3. Final product shipping.

## Run the mock-up

Open `index.html` in a browser (no build, no dependencies).

- Click a display: tap its glass. Shift+click: hard tap.
- `F` / `Shift+F`: add / remove fish. `W` / `Shift+W`: add / remove seaweed.
- `P`: depth (perspective) toggle. `D`: debug overlay (wall margin, velocity, look-ahead probe, curiosity target). `Space`: pause.

Tests (Node 18+):

```bash
npm test
```

## HoloCubic Lua App (`holocubic/`)

A 1:1 HoloCubic-compatible Lua 5.3 / LVGL app package (adapted from `clocteck/holocubic-apps/CyberAquarium`) with two switchable styles at 30 FPS on 320×240:

- **Style 1 — Neon Line/ASCII (`线条鱼缸`)**: 75% tilted/sloshing waterline with 20 s parked auto-leveling, 8 species (up to 10 small + 10 large: Blue Dart, Pink Tetra, Minnow, Tetra, Classic Large, X-Tail, Plume, and a 16-frame amber-to-ice-blue Jellyfish), 3 procedural line plants (`kelp`, `pennywort`, `feather`, 0–6 clumps), 0–2 articulated line crabs, and rising bubbles.
- **Style 2 — Planted Aquarium Espresso (`写实水族箱`)**: 6 dark-water aquascapes (`bg2`–`bg7`), 6 fish groups (0–4 each) across 13 tropical species with 8 swim-wave + 2 turn poses and loose schooling, air stone bubble columns, caustic light ripples, and custom PNG background/fish upload via WebUI.
- **Feeding**: timed, double-impulse IMU shake, I2S microphone clap/tap, or WebUI manual feed button (`POST /feed`).
- **Fishing mini-game**: toggle by tilting backward >35° for >2.5 s (or via WebUI); short-press `Home` / gamepad `A` to cast & reel across 3 difficulty windows; caught fish fly to the counter and respawn from the edge after 15 s; hold `Home` or press gamepad `Select`/`Home` to exit.
- **WebUI control panel**: served via HoloCubic `httpd` with dual-slot crash-safe JSON persistence (`settings.0.json` / `settings.1.json`).

### Build & deploy to HoloCubic SD card

Per `AGENTS.md`, binary fonts (`.bin`), sprites/backdrops (`.bmp`), and icons/previews (`.png`) are generated locally rather than committed to git:

```bash
# Build ready-to-copy 304-file package into output/holocubic/fish_tank/
# (uses DATA_ROOT/art/espresso/ if present, otherwise clean procedural Style 2 assets)
npm run build:holocubic
npm run verify:holocubic

# Or point explicitly to local Aquarium Espresso source PNGs:
python3 holocubic/tools/build_package.py --espresso-src /path/to/espresso-art

# Run Lua 5.3 tests
lua5.3 holocubic/tests/test_aquarium.lua
lua5.3 holocubic/tests/test_fishing.lua
lua5.3 holocubic/tests/test_web.lua
lua5.3 holocubic/tests/test_main_smoke.lua
```

Copy the built `output/holocubic/fish_tank/` folder to `/sd/apps/fish_tank/` on the HoloCubic SD card and rescan apps in Launcher. See [docs/HARDWARE_INSTALL.md](docs/HARDWARE_INSTALL.md) for the complete hardware BOM, assembly notes, SD/Wi-Fi LAN deployment steps, and on-device checklist.

## Code layout

- `docs/HARDWARE_INSTALL.md`: Hardware BOM (off-the-shelf HoloCubic & DIY ESP32-S3 reference), assembly, SD/LAN deployment, and on-device verification checklist.
- `holocubic/package/`: HoloCubic Lua 5.3 app source (`app.info`, `main.lua`, `aquarium.lua`, `espresso.lua`, `plants.lua`, `fishing.lua`, `fishing_input.lua`, `microphone.lua`, `web.lua`, `control.html`, `espresso-ui.js`, `info.html`).
- `holocubic/preview/index.html`: Zero-dependency offline 320×240 browser simulator.
- `holocubic/tools/`: `build_package.py` (procedural LVGL v8 fonts, jellyfish BMPs, Style 2 Espresso RGB565 BMPs/previews, `main.png`, `info.html` assembly) and `verify_package.py`.
- `holocubic/tests/`: Lua 5.3 unit and dual-style end-to-end runtime smoke tests.
- `src/sim.js`: v0.1 5-view browser mock-up simulation core (no DOM).
- `src/render.js`: v0.1 5-view Canvas2D renderer.
- `src/main.js`: v0.1 browser mock-up loop, input, controls.
- `test/sim.test.js`: v0.1 headless physics checks (`npm test`).
- `docs/rendering-plan.md`: draft plan for ASCII and pixel-art render backends.

## Coordinate system

World units ~cm. Tank 60 (x, left to right) x 40 (y, floor to lid) x 30 (z, front to back), water level 36.
Each display uses face coords `(u, v)`: u to the viewer's right, v up, depth measured from that glass. Mapping lives in `worldToFace` / `faceToWorld`.

| Display | u | v | depth |
|---|---|---|---|
| D1 front | x | y | z |
| D2 left | d - z | y | x |
| D3 right | z | y | w - x |
| D4 back | w - x | y | d - z |
| D5 top | x | z | h - y |

## Physics (v0.1)

- Fish: force-limited steering (Reynolds style). Intended heading random-walks, mostly horizontal. Pitch limited to ~40 deg. Minimum speed so fish never stall.
- Wall avoidance: quadratic push inside a 7-unit margin, sampled at the head and at a speed-scaled look-ahead probe; the intended heading is rotated away from the wall with a tangential slide for head-on approaches. Hard clamp at the glass as a last resort (counted as "glass hits").
- Body: follow-the-leader spine (7 joints), lateral tail wave whose amplitude and frequency scale with speed. Rendered as spine, ribs, head wedge, dorsal and pectoral fins, forked tail.
- Tap: `tapFace(face, u, v, strength)`. Per-fish intensity falls off with distance. Intensity >= 0.35 triggers a C-start: 40-120 ms latency, velocity kick, burst speed up to 26 u/s, panic decays over 1.3 s. All fish then become curious and approach the tap spot for 3-5 s. Seaweed gets an impulse.
- Seaweed: Verlet rope rooted on the floor, buoyancy, slow 2-axis current, pushed by passing fish.

Measured by `npm test` (seed-fixed): 20 min with random taps, no point leaves the tank; calm swimming 0 glass contacts in 10 min; startle peak ~17 u/s vs 5 u/s cruise.

## Hardware notes for phase 2

- Tap sensor per panel should report at least panel id and strength; position on the panel is optional (falls back to panel center).
- Each screen runs `drawView(ctx, sim, face, fullScreenRect, scale, opts)`; the sim runs once on the controller.
- Physical screen aspect per face: front/back 3:2, left/right 3:4, top 2:1 (with the 60x40x30 tank).
