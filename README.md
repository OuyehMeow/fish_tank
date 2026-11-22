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

## Code layout

- `src/sim.js`: simulation core, no DOM. Tank, fish, seaweed, tap handling, face coordinate maps. Runs in browser and Node, deterministic per seed.
- `src/render.js`: projects sim polylines onto each glass face. `drawView()` draws one display and is the unit that maps to one physical screen later.
- `src/main.js`: browser loop, input, controls.
- `test/sim.test.js`: headless physics checks.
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
