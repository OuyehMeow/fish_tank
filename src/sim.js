/*
 * Desktop Fish Tank - simulation core.
 *
 * Pure logic, no DOM. Runs in the browser (window.FishSim) and in Node
 * (require('./sim.js')) so the same code can later drive the hardware build.
 *
 * World coordinates (units ~ cm):
 *   x: 0 (left glass)  -> w (right glass)
 *   y: 0 (floor)       -> h (top lid), water fills to waterLevel
 *   z: 0 (front glass) -> d (back glass)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FishSim = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- vec3
  const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z });
  const copy = (a) => ({ x: a.x, y: a.y, z: a.z });
  const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z);
  const sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
  const mul = (a, s) => v3(a.x * s, a.y * s, a.z * s);
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  const len = (a) => Math.sqrt(dot(a, a));
  const dist = (a, b) => len(sub(a, b));
  const norm = (a, fallback) => {
    const l = len(a);
    return l > 1e-9 ? mul(a, 1 / l) : (fallback ? copy(fallback) : v3(1, 0, 0));
  };
  const limit = (a, m) => {
    const l = len(a);
    return l > m ? mul(a, m / l) : a;
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const UP = v3(0, 1, 0);
  const TAU = Math.PI * 2;

  // Deterministic RNG so tests and replays are reproducible.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ------------------------------------------------------------ species
  // Tier 0 is the "bone" fish of the mock-up. Later tiers (bigger, fancier)
  // are added here; the physics only reads these numbers.
  const SPECIES = {
    fry: {
      id: 'fry',
      name: 'Bone Fry',
      tier: 0,
      length: 7,              // body length, world units
      segments: 7,            // spine joints
      bodyHeight: 2.4,        // max rib height
      profile: [0.55, 0.95, 1.0, 0.9, 0.7, 0.45, 0.2],
      cruise: 5,              // normal swim speed (u/s)
      maxSpeed: 9,            // calm speed cap
      burst: 26,              // startle burst speed
      maxForce: 12,           // calm steering accel (u/s^2)
      panicForce: 120,        // startle steering accel
      wanderRate: 0.9,        // how fast the intended heading drifts (rad/s-ish)
      panicTime: 1.3,         // seconds for panic to decay to 0
      tailAmp: 0.9,           // tail undulation amplitude
      colors: ['#ffb86b', '#8fd3ff', '#ff8fb1', '#c3f584', '#d6b3ff'],
    },
  };

  // ---------------------------------------------------------- face maps
  // Each display is a glass face. (u, v) are face coords in world units with
  // u -> viewer's right, v -> viewer's up, depth measured from that glass.
  const FACES = ['front', 'left', 'right', 'back', 'top'];

  function faceDims(face, T) {
    switch (face) {
      case 'front':
      case 'back':
        return { fw: T.w, fh: T.h, dmax: T.d };
      case 'left':
      case 'right':
        return { fw: T.d, fh: T.h, dmax: T.w };
      case 'top':
        return { fw: T.w, fh: T.d, dmax: T.h };
    }
    throw new Error('unknown face ' + face);
  }

  function worldToFace(face, p, T) {
    switch (face) {
      case 'front': return { u: p.x, v: p.y, d: p.z };
      case 'back': return { u: T.w - p.x, v: p.y, d: T.d - p.z };
      case 'left': return { u: T.d - p.z, v: p.y, d: p.x };
      case 'right': return { u: p.z, v: p.y, d: T.w - p.x };
      case 'top': return { u: p.x, v: p.z, d: T.h - p.y }; // viewer stands at the front
    }
    throw new Error('unknown face ' + face);
  }

  function faceToWorld(face, u, v, T, depth = 0) {
    switch (face) {
      case 'front': return v3(u, v, depth);
      case 'back': return v3(T.w - u, v, T.d - depth);
      case 'left': return v3(depth, v, T.d - u);
      case 'right': return v3(T.w - depth, v, u);
      case 'top': return v3(u, T.h - depth, v);
    }
    throw new Error('unknown face ' + face);
  }

  // Inward-pointing push from walls/floor/surface. Magnitude 0 outside the
  // margin, rising quadratically to 1 at the glass and beyond (capped at 4).
  function wallPush(p, T, m) {
    const f = v3();
    const top = T.waterLevel;
    const k = (pen) => {
      const r = clamp(pen / m, 0, 2);
      return r * r;
    };
    if (p.x < m) f.x += k(m - p.x);
    if (p.x > T.w - m) f.x -= k(p.x - (T.w - m));
    if (p.y < m) f.y += k(m - p.y);
    if (p.y > top - m) f.y -= k(p.y - (top - m));
    if (p.z < m) f.z += k(m - p.z);
    if (p.z > T.d - m) f.z -= k(p.z - (T.d - m));
    return f;
  }

  function randUnit(rng) {
    // uniform on sphere
    const z = rng() * 2 - 1;
    const a = rng() * TAU;
    const r = Math.sqrt(1 - z * z);
    return v3(r * Math.cos(a), r * Math.sin(a), z);
  }

  // --------------------------------------------------------------- Fish
  class Fish {
    constructor(sim, species, pos, heading, colorIndex) {
      this.sim = sim;
      this.id = sim._nextId++;
      this.sp = species;
      this.color = species.colors[colorIndex % species.colors.length];
      this.pos = copy(pos);
      this.vel = mul(heading, species.cruise);
      this.intent = copy(heading);           // where the fish "wants" to go
      this.cruiseScale = 1;
      this.phase = sim.rng() * TAU;          // tail beat phase
      this.panic = 0;                        // 0 calm .. 1 full startle
      this.fleeDir = v3();
      this.pendingStartle = null;            // { delay, dir, intensity }
      this.interest = null;                  // { point, t } curiosity after a tap
      this.turnSide = sim.rng() < 0.5 ? -1 : 1;
      this.debug = { push: v3(), probe: copy(pos), desired: v3() };

      const seg = species.length / (species.segments - 1);
      this.segLen = seg;
      this.spine = [];
      for (let i = 0; i < species.segments; i++) {
        this.spine.push(sub(pos, mul(heading, seg * i)));
      }
      this._containSpine();
    }

    get speed() { return len(this.vel); }

    onTap(point, strength) {
      const T = this.sim.tank;
      const diag = Math.sqrt(T.w * T.w + T.h * T.h + T.d * T.d);
      const d = dist(this.pos, point);
      const intensity = strength * clamp(1 - d / (diag * 0.75), 0.08, 1);
      const rng = this.sim.rng;
      if (intensity >= 0.35) {
        // flee mostly horizontally, slightly downward, with some randomness
        let dir = norm(sub(this.pos, point), this.intent);
        dir = add(dir, mul(randUnit(rng), 0.35));
        dir.y = dir.y * 0.4 - 0.15;
        this.pendingStartle = {
          delay: 0.04 + rng() * 0.08,         // reaction latency
          dir: norm(dir),
          intensity: clamp(intensity, 0, 1),
        };
      }
      // every fish becomes curious about the tap spot afterwards
      this.interest = { point: copy(point), t: 3 + rng() * 2 };
    }

    update(dt) {
      const sp = this.sp;
      const sim = this.sim;
      const T = sim.tank;
      const rng = sim.rng;
      const margin = sim.cfg.wallMargin;

      // --- startle trigger (C-start: instant kick + panic state)
      if (this.pendingStartle) {
        this.pendingStartle.delay -= dt;
        if (this.pendingStartle.delay <= 0) {
          const s = this.pendingStartle;
          this.pendingStartle = null;
          this.panic = Math.max(this.panic, s.intensity);
          this.fleeDir = s.dir;
          this.intent = copy(s.dir);
          this.vel = add(this.vel, mul(s.dir, sp.burst * 0.6 * s.intensity));
          this.sim.events.push({ type: 'startle', fish: this.id, t: sim.time });
        }
      }

      let speed = len(this.vel);
      const dir = norm(this.vel, this.intent);

      // --- wander: the intended heading drifts slowly, mostly horizontally
      const jitter = randUnit(rng);
      jitter.y *= 0.3;
      this.intent = norm(add(this.intent, mul(jitter, sp.wanderRate * Math.sqrt(dt) * 1.4)));
      this.intent.y *= 1 - 1.2 * dt;          // relax toward level swimming
      this.intent = norm(this.intent, dir);
      this.cruiseScale = clamp(this.cruiseScale + (rng() - 0.5) * dt * 0.8, 0.6, 1.35);

      // --- wall avoidance: current position + look-ahead probe
      const look = 3 + speed * 0.55;
      const probe = add(this.pos, mul(dir, look));
      const pushNow = wallPush(this.pos, T, margin);
      const pushAhead = wallPush(probe, T, margin);
      const push = add(mul(pushNow, 1.5), pushAhead);
      const pushMag = len(push);
      if (pushMag > 1e-6) {
        const pn = mul(push, 1 / pushMag);
        // re-plan: rotate intention away from the wall ...
        let tangent = cross(pn, UP);
        if (len(tangent) < 0.2) tangent = cross(pn, v3(1, 0, 0));
        tangent = norm(tangent);
        if (dot(tangent, this.intent) < 0) tangent = mul(tangent, -1);
        // ... and if heading straight in, slide along it to break symmetry
        const headOn = clamp(-dot(this.intent, pn), 0, 1);
        this.intent = norm(add(this.intent, mul(add(pn, mul(tangent, headOn * 1.2)), pushMag * dt * 6)));
      }

      // --- separation from other fish
      const sep = v3();
      const sepDist = sp.length * 1.4;
      for (const o of sim.fish) {
        if (o === this) continue;
        const dvec = sub(this.pos, o.pos);
        const d = len(dvec);
        if (d < sepDist && d > 1e-6) {
          const w = 1 - d / sepDist;
          sep.x += (dvec.x / d) * w;
          sep.y += (dvec.y / d) * w * 0.5;
          sep.z += (dvec.z / d) * w;
        }
      }

      // --- desired velocity
      const cruise = sp.cruise * this.cruiseScale;
      let desired = mul(this.intent, cruise);

      if (this.interest) {
        this.interest.t -= dt;
        if (this.interest.t <= 0) this.interest = null;
        else if (this.panic < 0.1) {
          const toP = sub(this.interest.point, this.pos);
          const d = len(toP);
          if (d > margin * 0.8) {
            desired = add(mul(desired, 0.5), mul(toP, (cruise * 0.9) / d));
          } else {
            desired = mul(desired, 0.4); // hover near the glass
          }
        }
      }

      if (this.panic > 0) {
        desired = add(mul(desired, 1 - this.panic), mul(this.fleeDir, sp.burst * this.panic));
        this.panic = Math.max(0, this.panic - dt / sp.panicTime);
      }

      const avoidSpeed = 14 * (1 + 2 * this.panic + speed / sp.maxSpeed);
      desired = add(desired, mul(push, avoidSpeed));
      desired = add(desired, mul(sep, cruise * 1.5));

      // keep pitch moderate in what the fish asks for
      const hd = Math.hypot(desired.x, desired.z);
      desired.y = clamp(desired.y, -0.6 * hd - 2, 0.6 * hd + 2);

      // --- steering (force-limited => finite turning radius)
      const maxF = lerp(sp.maxForce, sp.panicForce, this.panic) + pushMag * 25;
      const steer = limit(sub(desired, this.vel), maxF);
      this.vel = add(this.vel, mul(steer, dt));

      speed = len(this.vel);
      const maxS = lerp(sp.maxSpeed, sp.burst, this.panic);
      const minS = sp.cruise * 0.3;
      if (speed > maxS) this.vel = mul(this.vel, maxS / speed);
      else if (speed < minS) this.vel = mul(norm(this.vel, dir), minS);

      // pitch limit ~40 deg on the actual body
      const hv = Math.hypot(this.vel.x, this.vel.z);
      const maxVy = hv * 0.84 + 0.3;
      if (Math.abs(this.vel.y) > maxVy) this.vel.y = Math.sign(this.vel.y) * maxVy;

      this.pos = add(this.pos, mul(this.vel, dt));
      this._containHead();

      // --- spine: follow-the-leader chain
      this.spine[0] = copy(this.pos);
      for (let i = 1; i < this.spine.length; i++) {
        const a = this.spine[i - 1];
        const dvec = sub(this.spine[i], a);
        this.spine[i] = add(a, mul(norm(dvec, mul(dir, -1)), this.segLen));
      }
      this._containSpine();

      // tail beat frequency rises with speed
      this.phase += dt * TAU * (0.8 + len(this.vel) * 0.18);

      this.debug.push = push;
      this.debug.probe = probe;
      this.debug.desired = desired;
    }

    _bounds(r) {
      const T = this.sim.tank;
      return { x0: r, x1: T.w - r, y0: r, y1: T.waterLevel - r, z0: r, z1: T.d - r };
    }

    _containHead() {
      const b = this._bounds(0.6);
      const p = this.pos;
      const v = this.vel;
      let hit = false;
      if (p.x < b.x0) { p.x = b.x0; if (v.x < 0) v.x *= -0.3; hit = true; }
      if (p.x > b.x1) { p.x = b.x1; if (v.x > 0) v.x *= -0.3; hit = true; }
      if (p.y < b.y0) { p.y = b.y0; if (v.y < 0) v.y *= -0.3; hit = true; }
      if (p.y > b.y1) { p.y = b.y1; if (v.y > 0) v.y *= -0.3; hit = true; }
      if (p.z < b.z0) { p.z = b.z0; if (v.z < 0) v.z *= -0.3; hit = true; }
      if (p.z > b.z1) { p.z = b.z1; if (v.z > 0) v.z *= -0.3; hit = true; }
      if (hit) this.sim.contacts++;
    }

    _containSpine() {
      const b = this._bounds(0.3);
      for (const p of this.spine) {
        p.x = clamp(p.x, b.x0, b.x1);
        p.y = clamp(p.y, b.y0, b.y1);
        p.z = clamp(p.z, b.z0, b.z1);
      }
    }

    // Line skeleton for rendering: renderer only projects polylines.
    skeleton() {
      const sp = this.sp;
      const n = this.spine.length;
      const pts = [];
      const frames = [];
      const spd = len(this.vel);
      const amp = sp.tailAmp * (0.35 + Math.min(spd / sp.maxSpeed, 2) * 0.45);
      for (let i = 0; i < n; i++) {
        const a = this.spine[Math.max(0, i - 1)];
        const b = this.spine[Math.min(n - 1, i + 1)];
        const fwd = norm(sub(a, b), this.vel);
        let side = cross(fwd, UP);
        if (len(side) < 1e-3) side = v3(0, 0, 1);
        side = norm(side);
        const up = cross(side, fwd);
        frames.push({ fwd, side, up });
        const t = i / (n - 1);
        const wave = Math.sin(this.phase - i * 0.9) * amp * Math.pow(t, 1.4);
        pts.push(add(this.spine[i], mul(side, wave)));
      }

      const lines = [];
      lines.push({ kind: 'spine', pts });

      // ribs (the "bones")
      for (let i = 1; i < n - 1; i++) {
        const h = sp.bodyHeight * 0.5 * sp.profile[i];
        const f = frames[i];
        lines.push({ kind: 'rib', pts: [add(pts[i], mul(f.up, h)), add(pts[i], mul(f.up, -h * 0.8))] });
      }

      // head outline: a small wedge
      const f0 = frames[0];
      const hh = sp.bodyHeight * 0.5 * sp.profile[0];
      const nose = add(pts[0], mul(f0.fwd, sp.length * 0.08));
      lines.push({
        kind: 'head',
        pts: [add(pts[1], mul(frames[1].up, hh * 1.2)), nose, add(pts[1], mul(frames[1].up, -hh)), ],
      });

      // dorsal fin
      const f2 = frames[2];
      lines.push({
        kind: 'fin',
        pts: [
          add(pts[2], mul(f2.up, sp.bodyHeight * 0.5)),
          add(pts[3], mul(frames[3].up, sp.bodyHeight * 0.95)),
          add(pts[4], mul(frames[4].up, sp.bodyHeight * 0.38)),
        ],
      });

      // pectoral fins (visible from the top)
      const f1 = frames[1];
      const flap = Math.sin(this.phase * 0.5) * 0.25;
      for (const s of [-1, 1]) {
        lines.push({
          kind: 'fin',
          pts: [pts[1], add(add(pts[1], mul(f1.side, s * (1.3 + flap))), mul(f1.fwd, -1.1))],
        });
      }

      // forked tail
      const fl = frames[n - 1];
      const tail = pts[n - 1];
      const tl = sp.length * 0.22;
      lines.push({
        kind: 'tail',
        pts: [
          add(add(tail, mul(fl.fwd, -tl)), mul(fl.up, tl * 0.8)),
          tail,
          add(add(tail, mul(fl.fwd, -tl)), mul(fl.up, -tl * 0.8)),
        ],
      });

      const eye = add(add(pts[0], mul(f0.fwd, -sp.length * 0.03)), mul(f0.up, hh * 0.35));
      return { id: this.id, color: this.color, lines, eye, head: pts[0] };
    }
  }

  // ------------------------------------------------------------ Seaweed
  // Verlet rope rooted on the floor: buoyancy pulls it up, a slow current
  // sways it, passing fish and taps push it.
  class Seaweed {
    constructor(sim, x, z, height) {
      this.sim = sim;
      this.id = sim._nextId++;
      const segs = Math.max(5, Math.round(height / 2.6));
      this.seg = height / segs;
      this.root = v3(x, 0, z);
      this.pts = [];
      this.prev = [];
      this.leafDirs = [];
      for (let i = 0; i <= segs; i++) {
        const p = v3(x, i * this.seg, z);
        this.pts.push(p);
        this.prev.push(copy(p));
        const a = i * 2.39996 + sim.rng() * 0.6; // golden-angle leaf spiral
        this.leafDirs.push(v3(Math.cos(a), 0, Math.sin(a)));
      }
      this.phase = sim.rng() * TAU;
    }

    step(dt) {
      const sim = this.sim;
      const T = sim.tank;
      const n = this.pts.length - 1;
      const cur = sim.current(this.phase);
      const damp = 0.985;
      const buoy = 28;
      for (let i = 1; i <= n; i++) {
        const p = this.pts[i];
        const pr = this.prev[i];
        const vx = (p.x - pr.x) * damp;
        const vy = (p.y - pr.y) * damp;
        const vz = (p.z - pr.z) * damp;
        this.prev[i] = copy(p);
        const h = i / n;
        p.x += vx + cur.x * h * dt * dt;
        p.y += vy + buoy * dt * dt;
        p.z += vz + cur.z * h * dt * dt;
      }
      // fish wake pushes the fronds
      for (const f of sim.fish) {
        const fs = Math.min(len(f.vel) / f.sp.maxSpeed, 3);
        const R = 3.2;
        for (let j = 0; j < f.spine.length; j += 2) {
          const fp = f.spine[j];
          for (let i = 1; i <= n; i++) {
            const p = this.pts[i];
            const dvec = sub(p, fp);
            const d = len(dvec);
            if (d < R && d > 1e-6) {
              const k = ((R - d) / R) * dt * (2 + fs * 8);
              p.x += (dvec.x / d) * k;
              p.y += (dvec.y / d) * k * 0.3;
              p.z += (dvec.z / d) * k;
            }
          }
        }
      }
      // length constraints
      for (let it = 0; it < 6; it++) {
        this.pts[0] = copy(this.root);
        for (let i = 1; i <= n; i++) {
          const a = this.pts[i - 1];
          const b = this.pts[i];
          const dvec = sub(b, a);
          const l = len(dvec) || 1e-6;
          const diff = (l - this.seg) / l;
          if (i === 1) {
            b.x -= dvec.x * diff; b.y -= dvec.y * diff; b.z -= dvec.z * diff;
          } else {
            a.x += dvec.x * diff * 0.5; a.y += dvec.y * diff * 0.5; a.z += dvec.z * diff * 0.5;
            b.x -= dvec.x * diff * 0.5; b.y -= dvec.y * diff * 0.5; b.z -= dvec.z * diff * 0.5;
          }
        }
      }
      for (const p of this.pts) {
        p.x = clamp(p.x, 0.2, T.w - 0.2);
        p.y = clamp(p.y, 0, T.waterLevel - 0.2);
        p.z = clamp(p.z, 0.2, T.d - 0.2);
      }
    }

    impulse(point, strength) {
      for (let i = 1; i < this.pts.length; i++) {
        const p = this.pts[i];
        const dvec = sub(p, point);
        const d = len(dvec);
        const k = strength * clamp(1 - d / 45, 0, 1) * 0.9 * (i / this.pts.length);
        const dn = norm(dvec);
        p.x += dn.x * k; p.z += dn.z * k;
      }
    }

    skeleton() {
      const lines = [{ kind: 'stem', pts: this.pts.map(copy) }];
      for (let i = 1; i < this.pts.length; i++) {
        const p = this.pts[i];
        const l = 1.6 * (1 - (i / this.pts.length) * 0.5);
        const d = this.leafDirs[i];
        lines.push({ kind: 'leaf', pts: [p, add(p, v3(d.x * l, l * 0.6, d.z * l))] });
      }
      return { id: this.id, lines };
    }
  }

  // --------------------------------------------------------------- Tank
  const DEFAULTS = {
    seed: 1,
    tank: { w: 60, h: 40, d: 30, waterLevel: 36 },
    wallMargin: 7,
    fixedDt: 1 / 120,
    maxFish: 8,
    maxWeeds: 8,
  };

  class Tank {
    constructor(opts = {}) {
      this.cfg = Object.assign({}, DEFAULTS, opts);
      this.cfg.tank = Object.assign({}, DEFAULTS.tank, opts.tank || {});
      this.tank = this.cfg.tank;
      this.rng = mulberry32(this.cfg.seed);
      this.time = 0;
      this.fish = [];
      this.weeds = [];
      this.taps = [];       // recent taps, for ripple rendering
      this.events = [];     // startle events etc. (consumed by UI / tests)
      this.contacts = 0;    // times a fish head had to be clamped at the glass
      this._acc = 0;
      this._nextId = 1;
      this._colorIdx = 0;
      this.gravel = [];
      const T = this.tank;
      for (let i = 0; i < 70; i++) {
        this.gravel.push(v3(this.rng() * T.w, 0, this.rng() * T.d));
      }
    }

    current(phase) {
      const t = this.time;
      return v3(
        Math.sin(t * 0.35 + phase) * 7 + Math.sin(t * 1.1 + phase * 2) * 2.5,
        0,
        Math.cos(t * 0.27 + phase) * 4
      );
    }

    addFish(speciesId = 'fry') {
      if (this.fish.length >= this.cfg.maxFish) return null;
      const sp = SPECIES[speciesId];
      const T = this.tank;
      const m = this.cfg.wallMargin + 2;
      const pos = v3(
        lerp(m, T.w - m, this.rng()),
        lerp(m, T.waterLevel - m, this.rng()),
        lerp(m, T.d - m, this.rng())
      );
      const a = this.rng() * TAU;
      const f = new Fish(this, sp, pos, v3(Math.cos(a), 0, Math.sin(a)), this._colorIdx++);
      this.fish.push(f);
      return f;
    }

    removeFish() {
      return this.fish.pop() || null;
    }

    addSeaweed() {
      if (this.weeds.length >= this.cfg.maxWeeds) return null;
      const T = this.tank;
      let best = null;
      let bestScore = -1;
      for (let k = 0; k < 20; k++) {
        const x = lerp(5, T.w - 5, this.rng());
        const z = lerp(4, T.d - 4, this.rng());
        let score = 1e9;
        for (const w of this.weeds) score = Math.min(score, Math.hypot(w.root.x - x, w.root.z - z));
        if (score > bestScore) { bestScore = score; best = { x, z }; }
      }
      const height = lerp(T.waterLevel * 0.45, T.waterLevel * 0.75, this.rng());
      const w = new Seaweed(this, best.x, best.z, height);
      this.weeds.push(w);
      return w;
    }

    removeSeaweed() {
      return this.weeds.pop() || null;
    }

    // Tap on a glass face. (u, v) are face coords in world units.
    // Hardware: each panel's tap sensor reports face + position/strength.
    tapFace(face, u, v, strength = 1) {
      const T = this.tank;
      const { fw, fh } = faceDims(face, T);
      const p = faceToWorld(face, clamp(u, 0, fw), clamp(v, 0, fh), T);
      this.tapPoint(p, strength, face);
      return p;
    }

    tapPoint(p, strength = 1, face = null) {
      this.taps.push({ p: copy(p), face, t0: this.time, strength });
      for (const f of this.fish) f.onTap(p, strength);
      for (const w of this.weeds) w.impulse(p, strength);
    }

    // Advance by real elapsed time using fixed sub-steps.
    update(frameDt) {
      this._acc += Math.min(frameDt, 0.25);
      const h = this.cfg.fixedDt;
      while (this._acc >= h) {
        this.step(h);
        this._acc -= h;
      }
    }

    step(dt) {
      this.time += dt;
      for (const f of this.fish) f.update(dt);
      for (const w of this.weeds) w.step(dt);
      if (this.taps.length) this.taps = this.taps.filter((t) => this.time - t.t0 < 1.2);
      if (this.events.length > 64) this.events.splice(0, this.events.length - 64);
    }
  }

  return {
    Tank,
    Fish,
    Seaweed,
    SPECIES,
    FACES,
    faceDims,
    worldToFace,
    faceToWorld,
    vec: { v3, add, sub, mul, dot, cross, len, dist, norm, limit, clamp, lerp },
  };
});
