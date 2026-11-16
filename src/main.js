/* Desktop Fish Tank - browser mock-up glue: loop, input, controls. */
(function () {
  'use strict';
  const { Tank } = window.FishSim;
  const R = window.FishRender;

  const canvas = document.getElementById('tank');
  const ctx = canvas.getContext('2d');
  const hud = document.getElementById('hud');

  const sim = new Tank({ seed: (Date.now() & 0xffff) || 1 });
  sim.addFish();
  sim.addFish();
  sim.addSeaweed();
  sim.addSeaweed();

  const opts = { perspective: true, debug: false, paused: false, hover: null };
  let layout = null;
  let cssW = 0, cssH = 0;

  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cssW = r.width;
    cssH = r.height;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout = R.layoutViews(cssW, cssH, sim.tank);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // ---- tap input (mouse / touch / pen). Shift = hard tap.
  function localPoint(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  canvas.addEventListener('pointerdown', (e) => {
    const q = localPoint(e);
    const hit = R.hitTest(layout, q.x, q.y);
    if (!hit) return;
    const strength = e.shiftKey ? 2 : 1;
    sim.tapFace(hit.face, hit.u, hit.v, strength);
    flash(`tap ${hit.face} (${hit.u.toFixed(0)}, ${hit.v.toFixed(0)}) x${strength}`);
  });
  canvas.addEventListener('pointermove', (e) => {
    const q = localPoint(e);
    const hit = R.hitTest(layout, q.x, q.y);
    opts.hover = hit ? hit.face : null;
    canvas.style.cursor = hit ? 'crosshair' : 'default';
  });
  canvas.addEventListener('pointerleave', () => { opts.hover = null; });

  // ---- controls
  const actions = {
    addFish: () => sim.addFish(),
    removeFish: () => sim.removeFish(),
    addWeed: () => sim.addSeaweed(),
    removeWeed: () => sim.removeSeaweed(),
    perspective: () => { opts.perspective = !opts.perspective; },
    debug: () => { opts.debug = !opts.debug; },
    pause: () => { opts.paused = !opts.paused; },
  };
  document.querySelectorAll('[data-action]').forEach((b) => {
    b.addEventListener('click', () => { actions[b.dataset.action](); syncButtons(); });
  });
  window.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input, textarea')) return;
    const k = e.key.toLowerCase();
    if (k === 'f') e.shiftKey ? actions.removeFish() : actions.addFish();
    else if (k === 'w') e.shiftKey ? actions.removeWeed() : actions.addWeed();
    else if (k === 'p') actions.perspective();
    else if (k === 'd') actions.debug();
    else if (k === ' ') { actions.pause(); e.preventDefault(); }
    else return;
    syncButtons();
  });
  function syncButtons() {
    document.querySelectorAll('[data-toggle]').forEach((b) => {
      b.setAttribute('aria-pressed', String(!!opts[b.dataset.toggle]));
    });
  }
  syncButtons();

  let flashMsg = '';
  let flashUntil = 0;
  function flash(msg) { flashMsg = msg; flashUntil = performance.now() + 1500; }

  // ---- loop
  let last = performance.now();
  let fps = 60;
  let hudT = 0;
  function frame(now) {
    const dt = (now - last) / 1000;
    last = now;
    fps = fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
    if (!opts.paused) sim.update(dt);

    ctx.fillStyle = R.THEME.bg;
    ctx.fillRect(0, 0, cssW, cssH);
    R.render(ctx, sim, layout, opts);

    hudT += dt;
    if (hudT > 0.25) {
      hudT = 0;
      const panicking = sim.fish.filter((f) => f.panic > 0).length;
      const parts = [
        `fish ${sim.fish.length}/${sim.cfg.maxFish}`,
        `weed ${sim.weeds.length}/${sim.cfg.maxWeeds}`,
        `t ${sim.time.toFixed(1)} s`,
        `${fps.toFixed(0)} fps`,
        `startled ${panicking}`,
        `glass hits ${sim.contacts}`,
      ];
      if (opts.paused) parts.push('PAUSED');
      if (now < flashUntil) parts.push(flashMsg);
      hud.textContent = parts.join('  ·  ');
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.tank = sim; // console access for tinkering
})();
