/*
 * Desktop Fish Tank - line renderer for the 5 glass displays.
 *
 * Each display shows the tank as seen through its own glass face. The
 * renderer only projects the polylines produced by sim.js, so the same
 * drawView() can later target 5 physical screens instead of one canvas.
 */
(function (root) {
  'use strict';
  const { worldToFace, faceDims, vec } = root.FishSim;

  const THEME = {
    bg: '#06121c',
    water: '#0a1d2b',
    frame: '#2f5670',
    frameFar: '#1a3447',
    grid: '#123044',
    surface: '#3f7fa3',
    gravel: '#8a7a5c',
    stem: '#5fcf86',
    leaf: '#3fa86a',
    eye: '#06121c',
    label: '#7fa9c4',
    ripple: '#bfe6ff',
    debug: '#ff5c7a',
    debug2: '#ffd36b',
  };

  const LABELS = { front: 'D1 FRONT', left: 'D2 LEFT', right: 'D3 RIGHT', back: 'D4 BACK', top: 'D5 TOP' };

  // ------------------------------------------------------------- layout
  // Two candidate layouts; pick the one that gives the bigger scale.
  //  wide (unfolded box):   [   ][top][    ][    ]
  //                         [lft][frt][rght][back]
  //  tall (phones):         [   ][top][    ]
  //                         [lft][frt][rght]
  //                         [   ][bck][    ]
  function layoutViews(cw, ch, T, pad = 12, gap = 10, labelH = 18) {
    const W = T.w, H = T.h, D = T.d;
    const cands = [];
    {
      const s = Math.min((cw - 2 * pad - 3 * gap) / (2 * D + 2 * W), (ch - 2 * pad - 2 * labelH - gap) / (D + H));
      cands.push({ name: 'wide', s });
    }
    {
      const s = Math.min((cw - 2 * pad - 2 * gap) / (2 * D + W), (ch - 2 * pad - 3 * labelH - 2 * gap) / (D + 2 * H));
      cands.push({ name: 'tall', s });
    }
    cands.sort((a, b) => b.s - a.s);
    const { name, s } = cands[0];
    const rects = {};
    if (name === 'wide') {
      const totW = (2 * D + 2 * W) * s + 3 * gap;
      const totH = (D + H) * s + 2 * labelH + gap;
      const x0 = (cw - totW) / 2, y0 = (ch - totH) / 2;
      const cx = [x0, x0 + D * s + gap, x0 + (D + W) * s + 2 * gap, x0 + (2 * D + W) * s + 3 * gap];
      const ry = [y0 + labelH, y0 + labelH + D * s + gap + labelH];
      rects.top = { x: cx[1], y: ry[0], w: W * s, h: D * s };
      rects.left = { x: cx[0], y: ry[1], w: D * s, h: H * s };
      rects.front = { x: cx[1], y: ry[1], w: W * s, h: H * s };
      rects.right = { x: cx[2], y: ry[1], w: D * s, h: H * s };
      rects.back = { x: cx[3], y: ry[1], w: W * s, h: H * s };
    } else {
      const totW = (2 * D + W) * s + 2 * gap;
      const totH = (D + 2 * H) * s + 3 * labelH + 2 * gap;
      const x0 = (cw - totW) / 2, y0 = (ch - totH) / 2;
      const cx = [x0, x0 + D * s + gap, x0 + (D + W) * s + 2 * gap];
      const ry = [y0 + labelH, y0 + 2 * labelH + D * s + gap, y0 + 3 * labelH + (D + H) * s + 2 * gap];
      rects.top = { x: cx[1], y: ry[0], w: W * s, h: D * s };
      rects.left = { x: cx[0], y: ry[1], w: D * s, h: H * s };
      rects.front = { x: cx[1], y: ry[1], w: W * s, h: H * s };
      rects.right = { x: cx[2], y: ry[1], w: D * s, h: H * s };
      rects.back = { x: cx[1], y: ry[2], w: W * s, h: H * s };
    }
    return { name, scale: s, rects };
  }

  // ---------------------------------------------------------- projector
  function makeProjector(face, rect, scale, T, perspective) {
    const { fw, fh, dmax } = faceDims(face, T);
    const cam = perspective ? 2.4 * Math.max(fw, fh) : Infinity;
    return function (p) {
      const f = worldToFace(face, p, T);
      const k = cam === Infinity ? 1 : cam / (cam + f.d);
      const u = fw / 2 + (f.u - fw / 2) * k;
      const v = fh / 2 + (f.v - fh / 2) * k;
      return { x: rect.x + u * scale, y: rect.y + rect.h - v * scale, k, depth: f.d / dmax };
    };
  }

  function polyline(ctx, P, pts) {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const q = P(pts[i]);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
  }

  function fade(depth) {
    return 1 - 0.6 * Math.min(Math.max(depth, 0), 1);
  }

  function drawTank(ctx, P, T, face) {
    const { v3 } = vec;
    const c = [];
    for (const x of [0, T.w]) for (const y of [0, T.h]) for (const z of [0, T.d]) c.push(v3(x, y, z));
    // floor grid
    ctx.strokeStyle = THEME.grid;
    ctx.lineWidth = 1;
    for (let x = 10; x < T.w; x += 10) polyline(ctx, P, [v3(x, 0, 0), v3(x, 0, T.d)]);
    for (let z = 10; z < T.d; z += 10) polyline(ctx, P, [v3(0, 0, z), v3(T.w, 0, z)]);
    // box edges
    const edges = [];
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      const a = c[i], b = c[j];
      const diff = (a.x !== b.x) + (a.y !== b.y) + (a.z !== b.z);
      if (diff === 1) edges.push([a, b]);
    }
    for (const [a, b] of edges) {
      const da = P(a).depth, db = P(b).depth;
      const far = Math.max(da, db) > 0.5;
      ctx.strokeStyle = far ? THEME.frameFar : THEME.frame;
      ctx.lineWidth = far ? 1 : 1.5;
      polyline(ctx, P, [a, b]);
    }
    // water surface
    const wl = T.waterLevel;
    ctx.strokeStyle = THEME.surface;
    ctx.globalAlpha = face === 'top' ? 0.35 : 0.7;
    ctx.setLineDash([4, 4]);
    polyline(ctx, P, [v3(0, wl, 0), v3(T.w, wl, 0), v3(T.w, wl, T.d), v3(0, wl, T.d), v3(0, wl, 0)]);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  function drawGravel(ctx, P, sim) {
    ctx.fillStyle = THEME.gravel;
    for (const g of sim.gravel) {
      const q = P(g);
      ctx.globalAlpha = fade(q.depth) * 0.8;
      ctx.fillRect(q.x - 1, q.y - 1, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  function drawWeed(ctx, P, sk, scale) {
    for (const ln of sk.lines) {
      const q = P(ln.pts[0]);
      ctx.globalAlpha = fade(q.depth);
      ctx.strokeStyle = ln.kind === 'stem' ? THEME.stem : THEME.leaf;
      ctx.lineWidth = Math.max(1, (ln.kind === 'stem' ? 0.32 : 0.2) * scale * q.k);
      polyline(ctx, P, ln.pts);
    }
    ctx.globalAlpha = 1;
  }

  function drawFish(ctx, P, sk, scale) {
    const hq = P(sk.head);
    const a = fade(hq.depth);
    ctx.globalAlpha = a;
    ctx.strokeStyle = sk.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const ln of sk.lines) {
      const w = ln.kind === 'spine' ? 0.32 : ln.kind === 'rib' ? 0.16 : 0.2;
      ctx.lineWidth = Math.max(1, w * scale * hq.k);
      polyline(ctx, P, ln.pts);
    }
    const eq = P(sk.eye);
    ctx.fillStyle = sk.color;
    ctx.beginPath();
    ctx.arc(eq.x, eq.y, Math.max(1.5, 0.35 * scale * eq.k), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawDebug(ctx, P, sim, scale) {
    const { v3, add, mul } = vec;
    const T = sim.tank;
    const m = sim.cfg.wallMargin;
    ctx.strokeStyle = THEME.debug;
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([3, 5]);
    ctx.lineWidth = 1;
    const x0 = m, x1 = T.w - m, y0 = m, y1 = T.waterLevel - m, z0 = m, z1 = T.d - m;
    const box = [
      [v3(x0, y0, z0), v3(x1, y0, z0), v3(x1, y1, z0), v3(x0, y1, z0), v3(x0, y0, z0)],
      [v3(x0, y0, z1), v3(x1, y0, z1), v3(x1, y1, z1), v3(x0, y1, z1), v3(x0, y0, z1)],
      [v3(x0, y0, z0), v3(x0, y0, z1)], [v3(x1, y0, z0), v3(x1, y0, z1)],
      [v3(x0, y1, z0), v3(x0, y1, z1)], [v3(x1, y1, z0), v3(x1, y1, z1)],
    ];
    for (const b of box) polyline(ctx, P, b);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    for (const f of sim.fish) {
      ctx.strokeStyle = THEME.debug2;
      ctx.lineWidth = 1;
      polyline(ctx, P, [f.pos, add(f.pos, mul(f.vel, 0.5))]);
      const pr = P(f.debug.probe);
      ctx.strokeStyle = vec.len(f.debug.push) > 0 ? THEME.debug : THEME.debug2;
      ctx.strokeRect(pr.x - 2, pr.y - 2, 4, 4);
      if (f.interest) {
        const ip = P(f.interest.point);
        ctx.strokeStyle = THEME.ripple;
        ctx.globalAlpha = 0.4;
        polyline(ctx, P, [f.pos, f.interest.point]);
        ctx.globalAlpha = 1;
        ctx.strokeRect(ip.x - 3, ip.y - 3, 6, 6);
      }
    }
  }

  function drawRipples(ctx, P, sim, face, scale) {
    for (const t of sim.taps) {
      const age = sim.time - t.t0;
      const q = P(t.p);
      const own = t.face === face;
      for (let r = 0; r < 3; r++) {
        const a = age - r * 0.12;
        if (a <= 0) continue;
        const rad = (2 + a * 22 * t.strength) * scale * q.k;
        ctx.globalAlpha = Math.max(0, 1 - a / 1.0) * (own ? 0.9 : 0.35);
        ctx.strokeStyle = THEME.ripple;
        ctx.lineWidth = own ? 2 : 1;
        ctx.beginPath();
        ctx.arc(q.x, q.y, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Draw one display. On hardware this is called once per physical screen
  // with rect = full screen.
  function drawView(ctx, sim, face, rect, scale, opts) {
    const T = sim.tank;
    const P = makeProjector(face, rect, scale, T, opts.perspective);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    ctx.fillStyle = THEME.water;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    drawTank(ctx, P, T, face);
    drawGravel(ctx, P, sim);

    // far-to-near ordering of weeds and fish
    const items = [];
    for (const w of sim.weeds) {
      const sk = w.skeleton();
      const mid = sk.lines[0].pts[Math.floor(sk.lines[0].pts.length / 2)];
      items.push({ d: P(mid).depth, draw: () => drawWeed(ctx, P, sk, scale) });
    }
    for (const f of sim.fish) {
      const sk = f.skeleton();
      items.push({ d: P(sk.head).depth, draw: () => drawFish(ctx, P, sk, scale) });
    }
    items.sort((a, b) => b.d - a.d);
    for (const it of items) it.draw();

    drawRipples(ctx, P, sim, face, scale);
    if (opts.debug) drawDebug(ctx, P, sim, scale);
    ctx.restore();

    // bezel + label
    ctx.strokeStyle = opts.hover === face ? THEME.ripple : THEME.frame;
    ctx.lineWidth = 1;
    ctx.strokeRect(rect.x - 0.5, rect.y - 0.5, rect.w + 1, rect.h + 1);
    ctx.fillStyle = THEME.label;
    ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'bottom';
    ctx.fillText(LABELS[face], rect.x, rect.y - 4);
  }

  function render(ctx, sim, layout, opts) {
    for (const face of ['top', 'left', 'front', 'right', 'back']) {
      drawView(ctx, sim, face, layout.rects[face], layout.scale, opts);
    }
  }

  // Screen point -> face coords on the glass (depth 0).
  function hitTest(layout, x, y) {
    for (const [face, r] of Object.entries(layout.rects)) {
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        return { face, u: (x - r.x) / layout.scale, v: (r.y + r.h - y) / layout.scale };
      }
    }
    return null;
  }

  root.FishRender = { THEME, LABELS, layoutViews, makeProjector, drawView, render, hitTest };
})(typeof self !== 'undefined' ? self : this);
