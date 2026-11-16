// Headless physics checks. Run: node test/sim.test.js
'use strict';
const assert = require('node:assert/strict');
const { Tank, vec } = require('../src/sim.js');

let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log('ok   ' + name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + name + '\n     ' + e.message);
  }
}

function inside(p, T, eps = 1e-6) {
  return p.x >= -eps && p.x <= T.w + eps && p.y >= -eps && p.y <= T.waterLevel + eps && p.z >= -eps && p.z <= T.d + eps;
}

test('fish and seaweed never leave the tank (20 min, random taps)', () => {
  const sim = new Tank({ seed: 42 });
  sim.addFish(); sim.addFish(); sim.addSeaweed(); sim.addSeaweed();
  const T = sim.tank;
  const steps = 20 * 60 * 120;
  for (let i = 0; i < steps; i++) {
    if (i % 600 === 0) {
      const faces = ['front', 'left', 'right', 'back', 'top'];
      const face = faces[Math.floor(sim.rng() * 5)];
      sim.tapFace(face, sim.rng() * 60, sim.rng() * 40, 1 + sim.rng());
    }
    sim.step(sim.cfg.fixedDt);
    for (const f of sim.fish) for (const p of f.spine) assert.ok(inside(p, T), `fish out at t=${sim.time.toFixed(2)}`);
    for (const w of sim.weeds) for (const p of w.pts) assert.ok(inside(p, T), 'weed out');
  }
});

test('wall avoidance: fish rarely touch the glass when calm', () => {
  const sim = new Tank({ seed: 7 });
  sim.addFish(); sim.addFish();
  const T = sim.tank;
  const steps = 10 * 60 * 120;
  let near = 0;
  let samples = 0;
  for (let i = 0; i < steps; i++) {
    sim.step(sim.cfg.fixedDt);
    for (const f of sim.fish) {
      const p = f.pos;
      const dmin = Math.min(p.x, T.w - p.x, p.y, T.waterLevel - p.y, p.z, T.d - p.z);
      samples++;
      if (dmin < 1.5) near++;
    }
  }
  const frac = near / samples;
  const perMin = sim.contacts / 10;
  console.log(`     head within 1.5 of glass: ${(frac * 100).toFixed(2)}%  clamp contacts/min: ${perMin.toFixed(2)}`);
  assert.ok(frac < 0.02, `too close to walls ${(frac * 100).toFixed(2)}%`);
  assert.ok(perMin < 1, `too many wall contacts ${perMin}`);
});

test('fish keep moving (no stalling)', () => {
  const sim = new Tank({ seed: 3 });
  const f = sim.addFish();
  let minSpeed = Infinity;
  let travelled = 0;
  let last = { ...f.pos };
  for (let i = 0; i < 60 * 120; i++) {
    sim.step(sim.cfg.fixedDt);
    minSpeed = Math.min(minSpeed, f.speed);
    travelled += vec.dist(last, f.pos);
    last = { ...f.pos };
  }
  console.log(`     min speed ${minSpeed.toFixed(2)}  distance in 60 s: ${travelled.toFixed(0)}`);
  assert.ok(minSpeed > 1, 'fish stalled');
  assert.ok(travelled > 150, 'fish barely moved');
});

test('tap startles a nearby fish: burst speed and moves away', () => {
  const sim = new Tank({ seed: 11 });
  const f = sim.addFish();
  // settle, then park the fish near the front glass, cruising sideways
  f.pos = { x: 30, y: 18, z: 9 };
  f.vel = { x: 5, y: 0, z: 0 };
  f.intent = { x: 1, y: 0, z: 0 };
  for (const p of f.spine) Object.assign(p, { x: 30, y: 18, z: 9 });
  const tap = sim.tapFace('front', 30, 18, 1.5);
  const d0 = vec.dist(f.pos, tap);
  let peak = 0;
  for (let i = 0; i < 0.5 * 120; i++) {
    sim.step(sim.cfg.fixedDt);
    peak = Math.max(peak, f.speed);
  }
  const d1 = vec.dist(f.pos, tap);
  console.log(`     peak speed ${peak.toFixed(1)} (cruise 5)  distance to tap ${d0.toFixed(1)} -> ${d1.toFixed(1)}`);
  assert.ok(peak > 15, 'no burst');
  assert.ok(d1 > d0 + 4, 'did not flee');
  assert.ok(sim.events.some((e) => e.type === 'startle'), 'no startle event');
});

test('far fish is curious, not startled, by a light tap', () => {
  const sim = new Tank({ seed: 5 });
  const f = sim.addFish();
  f.pos = { x: 50, y: 20, z: 24 };
  f.onTap({ x: 2, y: 5, z: 0 }, 0.6);
  assert.equal(f.pendingStartle, null);
  assert.ok(f.interest, 'should be curious');
});

test('deterministic for same seed', () => {
  const run = () => {
    const sim = new Tank({ seed: 99 });
    sim.addFish(); sim.addFish(); sim.addSeaweed();
    for (let i = 0; i < 3000; i++) sim.step(sim.cfg.fixedDt);
    return JSON.stringify(sim.fish.map((f) => f.pos));
  };
  assert.equal(run(), run());
});

if (failed) {
  console.log(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nall tests passed');
