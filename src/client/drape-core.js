// 3D virtual fitting core: a parametric body, parametric garments and a cloth
// solver. Pure functions and typed arrays only, so it runs in the page and in
// Node tests alike. Units: centimetres, seconds. +y is up, +z is the front.
//
// A garment is a set of tubes of cloth particles built in its designed shape
// around a "design body" (the wearer, or a standard size). The designed shape
// gives every thread its rest length; the solver then hangs the garment on the
// real body under gravity, so cloth that is too small stretches (strain map)
// and cloth that is too large falls into folds.
(function (root) {
  'use strict'
  const TAU = Math.PI * 2
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  const lerp = (a, b, t) => a + (b - a) * t
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }

  // ---------------------------------------------------------------- ellipses
  function circumference(a, b) {
    const h = ((a - b) / (a + b)) ** 2
    return Math.PI * (a + b) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h)))
  }
  // Half-axes of an ellipse with the given girth; aspect = depth / width.
  function radiiFor(girth, aspect) {
    const a = girth / circumference(1, aspect)
    return [a, a * aspect]
  }
  // Depth half-axis that gives `girth` for a fixed width half-axis.
  function depthFor(rx, girth) {
    let lo = rx * .35, hi = rx * 3
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (circumference(rx, mid) < girth) lo = mid; else hi = mid }
    return (lo + hi) / 2
  }
  // Points spaced evenly by arc length around an ellipse. `fractions` are arc
  // positions in turns measured from +x towards +z (the front).
  function ellipsePoints(rx, rz, fractions) {
    const S = 180, cum = new Float64Array(S + 1)
    let px = rx, pz = 0
    for (let i = 1; i <= S; i++) {
      const t = i / S * TAU, x = rx * Math.cos(t), z = rz * Math.sin(t)
      cum[i] = cum[i - 1] + Math.hypot(x - px, z - pz); px = x; pz = z
    }
    const total = cum[S]
    return fractions.map(f => {
      const target = (f - Math.floor(f)) * total
      let lo = 0, hi = S
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= target) lo = mid; else hi = mid }
      const t = (lo + (target - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo])) / S * TAU
      return [rx * Math.cos(t), rz * Math.sin(t)]
    })
  }
  // Monotone cubic interpolation through (xs, ys); xs ascending.
  function spline(xs, ys) {
    const n = xs.length, d = [], m = new Array(n)
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]))
    m[0] = d[0]; m[n - 1] = d[n - 2]
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = m[i + 1] = 0; continue }
      const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b
      if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i] }
    }
    return x => {
      if (x <= xs[0]) return ys[0]
      if (x >= xs[n - 1]) return ys[n - 1]
      let i = 0; while (x > xs[i + 1]) i++
      const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
    }
  }

  // -------------------------------------------------------------------- body
  const DEFAULT_BODY = { height: 168, chest: 88, underbust: 76, waist: 68, hips: 94, shoulder: 39 }
  const LIMITS = { height: [140, 200], chest: [70, 140], underbust: [60, 125], waist: [52, 130], hips: [74, 150], shoulder: [32, 50] }
  // Heights of the body landmarks as fractions of stature.
  const LEVEL = { neckTop: .872, neckBase: .852, hps: .85, neckline: .84, shoulder: .815, armpit: .768, chest: .725, underbust: .675, waist: .62, highHip: .57, hips: .52, crotch: .47, midThigh: .385, knee: .285, calf: .205, ankle: .05 }
  // Standard sizes as body girths (chest, waist, hips) for ready-to-wear grading.
  const SIZES = { XS: [80, 62, 86], S: [84, 66, 90], M: [88, 70, 94], L: [94, 76, 100], XL: [100, 82, 106], XXL: [106, 88, 112] }

  function completeBody(input) {
    const b = Object.assign({}, DEFAULT_BODY, input)
    for (const key in LIMITS) b[key] = clamp(+b[key] || DEFAULT_BODY[key], LIMITS[key][0], LIMITS[key][1])
    const scale = b.height / 168
    b.underbust = Math.min(b.underbust, b.chest - 2)
    b.neck = b.neck || 22 + b.chest * .14
    b.thigh = b.thigh || b.hips * .585
    b.knee = b.knee || b.hips * .39
    b.calf = b.calf || b.hips * .37
    b.ankle = b.ankle || 22 * scale
    b.biceps = b.biceps || b.chest * .31
    b.wrist = b.wrist || 15.5 * scale
    b.arm = b.arm || b.height * .345
    return b
  }
  // The same person regraded to a standard size: used as the body a ready-made
  // garment was designed for.
  function sizedBody(body, size) {
    const girths = SIZES[size]
    if (!girths) return completeBody(body)
    const b = completeBody(body), ratio = girths[0] / b.chest
    return completeBody({ height: b.height, chest: girths[0], underbust: b.underbust * ratio, waist: girths[1], hips: girths[2], shoulder: b.shoulder * (1 + (ratio - 1) * .5) })
  }

  // A column is a stack of horizontal ellipses sampled every STEP cm.
  const STEP = .5
  function column(name, levels, rings) {
    const ys = levels, fx = ['cx', 'cz', 'rx', 'rz'].map(k => spline(ys, rings.map(r => r[k])))
    const y0 = ys[0], y1 = ys[ys.length - 1], n = Math.ceil((y1 - y0) / STEP) + 1
    const cx = new Float32Array(n), cz = new Float32Array(n), rx = new Float32Array(n), rz = new Float32Array(n)
    for (let i = 0; i < n; i++) { const y = Math.min(y1, y0 + i * STEP); cx[i] = fx[0](y); cz[i] = fx[1](y); rx[i] = fx[2](y); rz[i] = fx[3](y) }
    const at = y => {
      const f = clamp((y - y0) / STEP, 0, n - 1), i = Math.min(n - 2, Math.floor(f)), t = f - i
      return { y, cx: lerp(cx[i], cx[i + 1], t), cz: lerp(cz[i], cz[i + 1], t), rx: lerp(rx[i], rx[i + 1], t), rz: lerp(rz[i], rz[i + 1], t) }
    }
    return { name, y0, y1, n, cx, cz, rx, rz, at }
  }

  function makeBody(input) {
    const b = completeBody(input), H = b.height, L = {}
    for (const key in LEVEL) L[key] = LEVEL[key] * H
    const ring = (girth, aspect, cz = 0) => { const [rx, rz] = radiiFor(girth, aspect); return { cx: 0, cz, rx, rz } }
    const chest = ring(b.chest, .78), hips = ring(b.hips, .7), waist = ring(b.waist, .76), neckR = b.neck / TAU
    chest.cz = chest.rz * .07; hips.cz = -hips.rz * .05
    // The torso closes under the seat and keeps the shoulder caps down to the
    // armpit, so cloth has something to rest on at both ends.
    const torso = column('torso',
      [L.crotch - H * .018, L.crotch, L.hips, L.highHip, L.waist, L.underbust, L.chest, L.armpit, L.shoulder, L.neckBase, L.neckTop],
      [
        { cx: 0, cz: hips.cz, rx: hips.rx * .6, rz: hips.rz * .5 },
        { cx: 0, cz: hips.cz, rx: hips.rx * .97, rz: hips.rz * .86 }, hips,
        ring(b.waist + (b.hips - b.waist) * .62, .72, hips.cz * .6), waist, ring(b.underbust, .74, chest.cz * .4), chest,
        { cx: 0, cz: chest.cz * .4, rx: Math.max(chest.rx * 1.01, b.shoulder * .485), rz: chest.rz * .88 },
        { cx: 0, cz: 0, rx: b.shoulder / 2, rz: chest.rz * .7 },
        { cx: 0, cz: 0, rx: neckR * 1.3, rz: neckR * 1.15 }, { cx: 0, cz: 0, rx: neckR, rz: neckR }
      ])
    const half = hips.rx / 2, circle = girth => girth / TAU
    const legRings = side => [
      { cx: side * half * .76, cz: 0, rx: circle(b.ankle), rz: circle(b.ankle) * 1.1 },
      { cx: side * half * .76, cz: 0, rx: circle(b.ankle), rz: circle(b.ankle) * 1.1 },
      { cx: side * half * .8, cz: -.6, rx: circle(b.calf), rz: circle(b.calf) },
      { cx: side * half * .86, cz: 0, rx: circle(b.knee), rz: circle(b.knee) },
      { cx: side * half * .95, cz: 0, rx: Math.min(half * .96, circle(b.thigh * .88)), rz: circle(b.thigh * .88) },
      { cx: side * half, cz: hips.cz * .6, rx: half * .94, rz: depthFor(half * .94, b.thigh) },
      { cx: side * half, cz: hips.cz, rx: half * .6, rz: hips.rz * .5 }
    ]
    const legLevels = [0, L.ankle, L.calf, L.knee, L.midThigh, L.crotch, L.crotch + H * .04]
    const legs = [column('legR', legLevels, legRings(1)), column('legL', legLevels, legRings(-1))]
    // Arms hang in a slight A-pose; each is a chain of spheres joined by cones.
    const angle = 14 * Math.PI / 180, rb = b.biceps / TAU, rw = b.wrist / TAU
    const arm = side => {
      const sx = b.shoulder / 2 - rb * .35, sy = L.shoulder - rb * .9, d = [side * Math.sin(angle), -Math.cos(angle), 0]
      const at = (t, r) => ({ x: side * sx + d[0] * t, y: sy + d[1] * t, z: d[2] * t, r })
      return { side, dir: d, points: [at(0, rb * 1.08), at(b.arm * .3, rb), at(b.arm * .52, rb * .8), at(b.arm, rw), at(b.arm + H * .05, rw * 1.25), at(b.arm + H * .1, rw * .7)] }
    }
    return { spec: b, H, L, torso, legs, arms: [arm(1), arm(-1)], head: { y: H * .936, rx: H * .044, ry: H * .066, rz: H * .052 } }
  }

  // Girth of the body at a landmark, measured on the model itself.
  function bodyGirth(body, level) {
    const r = body.torso.at(body.L[level])
    return circumference(r.rx, r.rz)
  }

  // ------------------------------------------------------------------ meshes
  // Skin over a list of rings. A ring is { c, u, v, ru, rv }: centre, two unit
  // vectors spanning its plane and the half-axes along them.
  function loft(rings, segments, capStart, capEnd) {
    const positions = [], indices = []
    for (const r of rings) for (let i = 0; i < segments; i++) {
      const t = i / segments * TAU, a = Math.cos(t) * r.ru, b = Math.sin(t) * r.rv
      positions.push(r.c[0] + r.u[0] * a + r.v[0] * b, r.c[1] + r.u[1] * a + r.v[1] * b, r.c[2] + r.u[2] * a + r.v[2] * b)
    }
    // Wind the triangles so that they face away from the axis of the tube.
    const first = rings[0], last = rings[rings.length - 1], u = first.u, v = first.v
    const axis = [last.c[0] - first.c[0], last.c[1] - first.c[1], last.c[2] - first.c[2]]
    const turn = (u[1] * v[2] - u[2] * v[1]) * axis[0] + (u[2] * v[0] - u[0] * v[2]) * axis[1] + (u[0] * v[1] - u[1] * v[0]) * axis[2] > 0
    for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < segments; i++) {
      const n = (i + 1) % segments, a = r * segments + i, b = r * segments + n, c = a + segments, d = b + segments
      if (turn) indices.push(a, b, c, b, d, c); else indices.push(a, c, b, b, c, d)
    }
    const cap = (ringIndex, outward) => {
      const centre = positions.length / 3, r = rings[ringIndex]
      positions.push(r.c[0], r.c[1], r.c[2])
      for (let i = 0; i < segments; i++) {
        const a = ringIndex * segments + i, b = ringIndex * segments + (i + 1) % segments
        if (outward === turn) indices.push(centre, a, b); else indices.push(centre, b, a)
      }
    }
    if (capStart) cap(0, false)
    if (capEnd) cap(rings.length - 1, true)
    return { positions: new Float32Array(positions), indices: new Uint32Array(indices) }
  }
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1]
  const flat = r => ({ c: [r.cx, r.y, r.cz], u: X, v: Z, ru: r.rx, rv: r.rz })
  function ellipsoid(c, rx, ry, rz, segments = 20, stacks = 12) {
    const rings = []
    for (let s = 0; s <= stacks; s++) {
      const p = -Math.PI / 2 + Math.PI * s / stacks, k = Math.max(.02, Math.cos(p))
      rings.push({ c: [c[0], c[1] + ry * Math.sin(p), c[2]], u: X, v: Z, ru: rx * k, rv: rz * k })
    }
    return loft(rings, segments, true, true)
  }
  // Triangle meshes of the body for rendering and export.
  function bodyMeshes(body) {
    const out = [], stack = (col, segments, capTop) => {
      const rings = []
      for (let y = col.y0; y < col.y1; y += 1.5) rings.push(flat(col.at(y)))
      rings.push(flat(col.at(col.y1)))
      return loft(rings, segments, true, capTop)
    }
    out.push(Object.assign({ name: 'torso' }, stack(body.torso, 40, true)))
    body.legs.forEach(leg => {
      out.push(Object.assign({ name: leg.name }, stack(leg, 24, true)))
      const a = leg.at(0)
      out.push(Object.assign({ name: leg.name + '-foot' }, ellipsoid([a.cx, body.H * .018, a.cz + body.H * .04], body.H * .026, body.H * .018, body.H * .075, 16, 8)))
    })
    body.arms.forEach(arm => {
      const d = arm.dir, u = [arm.side * Math.cos(Math.asin(Math.abs(d[0]))), Math.abs(d[0]), 0]
      const rings = []
      arm.points.forEach((p, i) => {
        const next = arm.points[i + 1]
        rings.push({ c: [p.x, p.y, p.z], u, v: Z, ru: p.r, rv: p.r * (i >= 4 ? .55 : 1) })
        if (next) for (let k = 1; k < 4; k++) {
          const t = k / 4
          rings.push({ c: [lerp(p.x, next.x, t), lerp(p.y, next.y, t), lerp(p.z, next.z, t)], u, v: Z, ru: lerp(p.r, next.r, t), rv: lerp(p.r * (i >= 4 ? .55 : 1), next.r * (i >= 3 ? .55 : 1), t) })
        }
      })
      const top = arm.points[0]
      out.push(Object.assign({ name: arm.side > 0 ? 'armR' : 'armL' }, loft(rings, 16, false, true)))
      out.push(Object.assign({ name: (arm.side > 0 ? 'armR' : 'armL') + '-cap' }, ellipsoid([top.x, top.y, top.z], top.r, top.r, top.r, 16, 8)))
    })
    const h = body.head
    out.push(Object.assign({ name: 'head' }, ellipsoid([0, h.y, h.rz * .12], h.rx, h.ry, h.rz, 28, 18)))
    return out
  }

  // ---------------------------------------------------------------- garments
  const GARMENTS = {
    circle: { zh: '全圆裙', en: 'Full-circle skirt', ease: 0, length: 62, flare: 0, range: [30, 100] },
    semicircle: { zh: '半圆裙', en: 'Half-circle skirt', ease: 0, length: 62, flare: 0, range: [30, 100] },
    aline: { zh: 'A 字裙', en: 'A-line skirt', ease: 6, length: 60, flare: .35, range: [30, 100] },
    pencil: { zh: '铅笔裙', en: 'Pencil skirt', ease: 3, length: 58, flare: 0, range: [35, 90] },
    bodice: { zh: '合体上衣', en: 'Fitted top', ease: 5, length: 56, flare: 0, range: [40, 75] },
    dress: { zh: '连衣裙', en: 'Dress', ease: 5, length: 104, flare: .35, range: [75, 140] },
    trousers: { zh: '直筒裤', en: 'Trousers', ease: 6, length: 98, flare: .2, range: [40, 112] },
    jacket: { zh: '夹克', en: 'Jacket', ease: 12, length: 62, flare: 0, range: [45, 85] },
    coat: { zh: '大衣', en: 'Coat', ease: 18, length: 108, flare: .2, range: [85, 135] }
  }
  // Physical presets. bend: 0 limp … 1 board-like. stretch: elastic range in %.
  const FABRICS = {
    silk: { zh: '真丝缎', en: 'Silk satin', gsm: 80, bend: .06, stretch: 3, friction: .12, thickness: .03, sheen: .9, rough: .32 },
    wool: { zh: '精纺羊毛', en: 'Worsted wool', gsm: 260, bend: .42, stretch: 4, friction: .45, thickness: .08, sheen: .15, rough: .82 },
    tweed: { zh: '粗花呢', en: 'Tweed', gsm: 380, bend: .66, stretch: 2, friction: .6, thickness: .16, sheen: .05, rough: .95 },
    linen: { zh: '亚麻布', en: 'Linen', gsm: 190, bend: .5, stretch: 1.5, friction: .5, thickness: .06, sheen: .05, rough: .9 },
    velvet: { zh: '丝绒', en: 'Velvet', gsm: 300, bend: .26, stretch: 3, friction: .7, thickness: .14, sheen: 1, rough: .7 },
    organza: { zh: '欧根纱', en: 'Organza', gsm: 40, bend: .6, stretch: 1, friction: .3, thickness: .02, sheen: .6, rough: .4 },
    denim: { zh: '牛仔布', en: 'Denim', gsm: 400, bend: .78, stretch: 1.5, friction: .6, thickness: .1, sheen: .05, rough: .9 },
    leather: { zh: '皮革', en: 'Leather', gsm: 600, bend: .92, stretch: 1, friction: .7, thickness: .12, sheen: .5, rough: .5 },
    jersey: { zh: '针织汗布', en: 'Jersey knit', gsm: 200, bend: .1, stretch: 40, friction: .5, thickness: .07, sheen: .05, rough: .9 }
  }

  const TORSO = 1, LEG_R = 2, LEG_L = 4, ARM_R = 8, ARM_L = 16
  const WEFT = 0, WARP = 1, SHEAR = 2, BEND = 3

  // Collects particles, triangles and threads while the tubes are laid out.
  function clothBuilder() {
    const pos = [], pinned = [], mask = [], uv = [], tris = [], edges = [], kinds = [], tubes = [], side = [], cut = []
    // Every free particle is tethered to the pinned particle it hangs from, so a
    // long garment cannot sag like rubber however few solver passes are run.
    const anchor = [], reach = []
    const add = (p, pin, m, u, v, s = 0) => { pos.push(p[0], p[1], p[2]); pinned.push(pin ? 1 : 0); mask.push(m); uv.push(u, v); side.push(s); cut.push(-1); anchor.push(-1); reach.push(0); return pinned.length - 1 }
    const edge = (a, b, kind) => { if (a !== b) { edges.push(a, b); kinds.push(kind) } }
    const gap = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2])
    const tether = (child, parent) => {
      if (pinned[child] || anchor[child] >= 0) return
      if (pinned[parent]) { anchor[child] = parent; reach[child] = gap(child, parent) }
      else if (anchor[parent] >= 0) { anchor[child] = anchor[parent]; reach[child] = reach[parent] + gap(child, parent) }
    }
    // rows: arrays of particle indices, all of the same length, forming a tube.
    function skin(name, rows, opts = {}) {
      const M = rows.length, N = rows[0].length, hide = opts.hide || (() => false)
      for (let r = 0; r < M; r++) {
        for (let i = 0; i < N; i++) {
          const n = (i + 1) % N, a = rows[r][i], b = rows[r][n]
          edge(a, b, WEFT)
          edge(a, rows[r][(i + 2) % N], BEND)
          if (r < M - 1) {
            const c = rows[r + 1][i], d = rows[r + 1][n]
            edge(a, c, WARP); edge(a, d, SHEAR); edge(b, c, SHEAR); tether(c, a)
            if (r < M - 2) edge(a, rows[r + 2][i], BEND)
            if (!hide(r, i)) { if (opts.flip) tris.push(a, c, b, b, c, d); else tris.push(a, b, c, b, d, c) }
          }
        }
      }
      tubes.push({ name, rows, levels: opts.levels || [], label: opts.label || name, piece: opts.piece || 'tube', outer: opts.outer || 0, hidden: opts.hiddenCount || (() => 0) })
    }
    function finish(meta) {
      const n = pinned.length, p = new Float32Array(pos), e = new Uint32Array(edges), rest = new Float32Array(e.length / 2)
      for (let k = 0; k < rest.length; k++) {
        const a = e[2 * k] * 3, b = e[2 * k + 1] * 3
        rest[k] = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2])
      }
      for (const tube of tubes) tube.circ = tube.rows.map(row => {
        let sum = 0
        for (let i = 0; i < row.length; i++) {
          const a = row[i] * 3, b = row[(i + 1) % row.length] * 3
          sum += Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2])
        }
        return sum
      })
      return Object.assign({
        n, pos: p, design: p.slice(), pinned: new Uint8Array(pinned), mask: new Uint8Array(mask), side: new Int8Array(side),
        uv: new Float32Array(uv), cut: new Float32Array(cut), tris: new Uint32Array(tris), edges: e, kinds: new Uint8Array(kinds), rest, tubes,
        anchor: new Int32Array(anchor), reach: new Float32Array(reach)
      }, meta)
    }
    return { add, skin, finish, tether, cut }
  }

  // Arc positions of the N particles of a ring; the seam sits at centre back.
  const around = N => Array.from({ length: N }, (_, i) => i / N - .25)

  function buildGarment(designBody, design) {
    const kind = GARMENTS[design.kind] ? design.kind : 'circle', spec = GARMENTS[kind]
    const body = designBody, L = body.L, H = body.H, b = body.spec
    const ease = design.ease ?? spec.ease, length = clamp(design.length ?? spec.length, spec.range[0], spec.range[1])
    const flare = clamp(design.flare ?? spec.flare, 0, 1)
    const E = ease / TAU, waistEase = 1.5 / TAU
    const cloth = clothBuilder()
    const torsoAt = y => body.torso.at(clamp(y, L.crotch, body.torso.y1))
    // One horizontal row of particles on the ellipse `r`.
    const flatRow = (r, N, pin, mask, v) => {
      const c = circumference(r.rx, r.rz)
      return ellipsePoints(r.rx, r.rz, around(N)).map(([x, z], i) => cloth.add([r.cx + x, r.y, r.cz + z], pin, mask, i / N * c, v))
    }
    const BODY = TORSO | LEG_R | LEG_L

    if (['circle', 'semicircle', 'aline', 'pencil'].includes(kind)) {
      const waist = torsoAt(L.waist), N = kind === 'circle' ? 96 : 72, M = Math.max(8, Math.round(length / 2.4))
      const sin = kind === 'circle' ? 1 : kind === 'semicircle' ? .5 : kind === 'aline' ? .18 + flare * .4 : 0
      const cos = Math.sqrt(1 - sin * sin), rows = [], levels = []
      for (let r = 0; r <= M; r++) {
        const s = r / M * length, y = L.waist - s * cos
        const fit = lerp(waistEase, E, smooth(s / (L.waist - L.hips)))
        let rx = waist.rx + waistEase + s * sin, rz = waist.rz + waistEase + s * sin, cz = waist.cz
        if (kind === 'pencil' || kind === 'aline') {
          // Follow the body down to the hip, then fall straight (or keep flaring).
          const hip = torsoAt(Math.max(L.hips, L.waist - s))
          rx = Math.max(rx, hip.rx + fit); rz = Math.max(rz, hip.rz + fit); cz = lerp(waist.cz, hip.cz, smooth(s / (L.waist - L.hips)))
        }
        rows.push(flatRow({ y, cx: 0, cz, rx, rz }, N, r === 0, BODY, s)); levels.push(L.waist - s)
      }
      cloth.skin('skirt', rows, { levels, label: 'skirt', piece: sin > .45 ? 'sector' : 'panel' })
      return cloth.finish({ kind, ease, length, flare, top: 'waist' })
    }

    if (kind === 'trousers') {
      const N = 64, K = 8, NL = N / 2 + K, crotchY = L.crotch - 1.5, rise = L.waist - crotchY
      const MP = Math.max(5, Math.round(rise / 2.3)), rows = [], levels = []
      for (let r = 0; r <= MP; r++) {
        const y = L.waist - r / MP * rise, ring = torsoAt(y), fit = lerp(waistEase, E, smooth((L.waist - y) / (L.waist - L.hips)))
        rows.push(flatRow({ y, cx: 0, cz: ring.cz, rx: ring.rx + fit, rz: ring.rz + fit }, N, r === 0, BODY, L.waist - y)); levels.push(y)
      }
      cloth.skin('pelvis', rows, { levels, label: 'pelvis', piece: 'pelvis' })
      // The crotch seam runs under the body from centre front to centre back.
      const seat = rows[MP]
      const frontZ = torsoAt(crotchY).cz + torsoAt(crotchY).rz + E, backZ = torsoAt(crotchY).cz - torsoAt(crotchY).rz - E
      const seam = []
      for (let k = 1; k < K; k++) {
        seam.push(cloth.add([0, crotchY - Math.sin(k / K * Math.PI) * 1.2, lerp(frontZ, backZ, k / K)], false, TORSO, 0, rise))
        cloth.tether(seam[k - 1], k <= K / 2 ? seat[N / 2] : seat[0])
      }
      const hemY = Math.max(2.5, L.waist - length), legLength = crotchY - hemY, ML = Math.max(3, Math.round(legLength / 2.5))
      const hemR = (21 + flare * 38) * (H / 168) / TAU * 2
      for (const sideSign of [1, -1]) {
        const leg = body.legs[sideSign > 0 ? 0 : 1], mask = TORSO | (sideSign > 0 ? LEG_R : LEG_L)
        const top = sideSign > 0
          ? [...seat.slice(0, N / 2 + 1), ...seam]
          : [...seat.slice(N / 2), seat[0], ...seam.slice().reverse()]
        const legRows = [top], legLevels = [crotchY], f = (N / 2) / NL
        const thigh = leg.at(crotchY)
        for (let r = 1; r <= ML; r++) {
          const t = r / ML, y = crotchY - t * legLength, under = leg.at(y)
          const rx = Math.max(under.rx + 1.2, lerp(thigh.rx + E * .8, hemR, t)), rz = Math.max(under.rz + 1.2, lerp(thigh.rz + E * .8, hemR, t))
          const c = circumference(rx, rz)
          // The right leg runs back → outside → front → inside; the left leg mirrors it.
          const ringPts = ellipsePoints(rx, rz, Array.from({ length: NL }, (_, j) => j / NL - f / 2))
          const row = []
          for (let j = 0; j < NL; j++) {
            const q = sideSign > 0 ? ringPts[j] : ringPts[((N / 2 - j) % NL + NL) % NL]
            row.push(cloth.add([Math.abs(under.cx) * sideSign + q[0] * sideSign, y, under.cz + q[1]], false, mask, j / NL * c, rise + t * legLength, sideSign))
          }
          legRows.push(row); legLevels.push(y)
        }
        cloth.skin(sideSign > 0 ? 'legR' : 'legL', legRows, { levels: legLevels, label: 'leg', piece: 'leg', outer: N / 2 })
      }
      return cloth.finish({ kind, ease, length, flare, top: 'waist' })
    }

    // Tops, dresses, jackets and coats hang from the neckline.
    const sleeves = kind === 'jacket' || kind === 'coat', straight = sleeves
    const N = 72, topY = L.neckline, hemY = Math.max(6, L.hps - length), M = Math.max(10, Math.round((topY - hemY) / 2.3))
    const chest = torsoAt(L.chest), waist = torsoAt(L.waist), hips = torsoAt(L.hips)
    const rows = [], levels = []
    for (let r = 0; r <= M; r++) {
      const y = topY - r / M * (topY - hemY), under = torsoAt(y)
      const fit = lerp(.5, E, smooth((topY - y) / (topY - L.armpit)))
      let rx = under.rx + fit, rz = under.rz + fit, cz = under.cz
      if (y < L.chest && straight) { rx = Math.max(rx, chest.rx + E - (kind === 'jacket' ? smooth((L.chest - y) / (L.chest - L.waist)) * 1.5 : 0)); rz = Math.max(rz, chest.rz * .94 + E) }
      if (y < L.waist && (kind === 'dress' || kind === 'coat')) {
        const d = (L.waist - y) * (.06 + flare * .5), base = kind === 'coat' ? chest : waist
        rx = Math.max(rx, base.rx + E + d, y < L.hips ? hips.rx + E : 0); rz = Math.max(rz, base.rz + E + d, y < L.hips ? hips.rz + E : 0)
      } else if (y < L.hips) { rx = Math.max(rx, hips.rx + E); rz = Math.max(rz, hips.rz + E) }
      rows.push(flatRow({ y, cx: 0, cz, rx, rz }, N, r === 0, BODY, topY - y)); levels.push(y)
    }
    // Sleeveless styles leave an armhole open on each side.
    // The opening is an oval. Each particle carries `cut`, positive inside the
    // opening, so a renderer can trim the cloth along a smooth edge.
    const armTop = L.shoulder + 1, armBottom = L.armpit - 3.5, armMid = (armTop + armBottom) / 2, armHalf = (armTop - armBottom) / 2, armWide = N * .1
    const cutAt = (r, i) => {
      const u = Math.min(Math.abs(i - N / 4), Math.abs(i - 3 * N / 4)) / armWide, v = (levels[r] - armMid) / armHalf
      return 1 - u * u - v * v
    }
    if (!sleeves) rows.forEach((row, r) => row.forEach((index, i) => { cloth.cut[index] = cutAt(r, i) }))
    const inArmhole = (r, i) => !sleeves && cutAt(r, i) > 0 && cutAt(r, i + 1) > 0 && cutAt(r + 1, i) > 0 && cutAt(r + 1, i + 1) > 0
    const armholeWidth = r => sleeves ? 0 : armWide * Math.sqrt(Math.max(0, 1 - ((levels[r] - armMid) / armHalf) ** 2))
    cloth.skin('body', rows, { levels, hide: inArmhole, label: 'body', piece: 'panel', hiddenCount: armholeWidth })
    if (sleeves) {
      const NS = 28, sleeveLength = b.arm * .97, MS = Math.round(sleeveLength / 2.6), rb = b.biceps / TAU, rw = b.wrist / TAU
      // The sleeve head is a dome over the shoulder; below it the sleeve tapers to the cuff.
      const capR = rb * 1.08 + 1.4 + E * .3, cap = [28, 52, 74].map(deg => deg * Math.PI / 180)
      for (const arm of body.arms) {
        const d = arm.dir, s0 = arm.points[0], u = [arm.side * Math.cos(Math.asin(Math.abs(d[0]))), Math.abs(d[0]), 0]
        const sleeveRows = [], mask = arm.side > 0 ? ARM_R : ARM_L
        let v = 0, last = null
        const ringAt = (along, radius, pin) => {
          if (last) v += Math.hypot(along - last[0], radius - last[1])
          last = [along, radius]
          const row = []
          for (let i = 0; i < NS; i++) {
            const a = i / NS * TAU, ca = Math.cos(a) * radius, sa = Math.sin(a) * radius
            row.push(cloth.add([s0.x + d[0] * along + u[0] * ca, s0.y + d[1] * along + u[1] * ca, s0.z + d[2] * along + sa], pin, mask, i / NS * TAU * radius, v))
          }
          sleeveRows.push(row)
        }
        cap.forEach((angle, k) => ringAt(-capR * Math.cos(angle), capR * Math.sin(angle), k === 0))
        for (let r = 0; r <= MS; r++) {
          const t = r / MS
          ringAt(t * sleeveLength, lerp(Math.max(capR, rb + 1.7 + E * .35), rw + 1.7 + E * .25, smooth(t * 1.15)), false)
        }
        cloth.skin(arm.side > 0 ? 'sleeveR' : 'sleeveL', sleeveRows, { flip: arm.side < 0, label: 'sleeve', piece: 'sleeve' })
      }
    }
    return cloth.finish({ kind, ease, length, flare, top: 'neck' })
  }

  // ------------------------------------------------------------------ solver
  function createSim(cloth, body, fabricInput) {
    const fabric = Object.assign({}, FABRICS.wool, fabricInput)
    const n = cloth.n, pos = cloth.pos, prev = new Float32Array(n * 3), vel = new Float32Array(n * 3)
    const contact = new Uint8Array(n), edges = cloth.edges, kinds = cloth.kinds, rest = cloth.rest
    const weight = new Float32Array(n), mask = cloth.mask, sides = cloth.side, anchor = cloth.anchor, reach = cloth.reach
    for (let i = 0; i < n; i++) weight[i] = cloth.pinned[i] ? 0 : 1
    const stretchiness = 4e-7 * Math.pow(Math.max(.5, fabric.stretch), .7)
    const compliance = [stretchiness, stretchiness, stretchiness * (10 + 50 * (1 - fabric.bend)), Math.pow(10, -1.2 - 3.8 * fabric.bend) * Math.sqrt(fabric.gsm / 200)]
    const slack = 1.004 + fabric.stretch * .0012
    const margin = .15 + fabric.thickness, drag = 1.2 + 60 / fabric.gsm
    const columns = [body.torso, body.legs[0], body.legs[1]], columnBit = [TORSO, LEG_R, LEG_L]
    const arms = [body.arms[0], body.arms[1]], armBit = [ARM_R, ARM_L]
    const sim = { cloth, fabric, time: 0, speed: 0, wind: 0, grab: null, passes: 2 }

    function collide(i) {
      const k = i * 3, m = mask[i]
      let hit = 0
      for (let c = 0; c < 3; c++) {
        if (!(m & columnBit[c])) continue
        const col = columns[c], y = pos[k + 1]
        if (y < col.y0 || y > col.y1) continue
        const f = (y - col.y0) / STEP, j = Math.min(col.n - 2, f | 0), t = f - j
        const cx = col.cx[j] + (col.cx[j + 1] - col.cx[j]) * t, cz = col.cz[j] + (col.cz[j + 1] - col.cz[j]) * t
        const rx = col.rx[j] + (col.rx[j + 1] - col.rx[j]) * t + margin, rz = col.rz[j] + (col.rz[j + 1] - col.rz[j]) * t + margin
        const dx = pos[k] - cx, dz = pos[k + 2] - cz, ax = dx / rx, az = dz / rz, q = ax * ax + az * az
        if (q < 1) {
          if (q < 1e-8) { pos[k + 2] = cz + rz } else {
            // Push out along the surface normal. Where the body slopes (shoulders,
            // under the bust, over the seat) part of the push is vertical, so cloth
            // rests on the body instead of sliding down it.
            const slope = -(ax * ax * (col.rx[j + 1] - col.rx[j]) + az * az * (col.rz[j + 1] - col.rz[j])) / (q * STEP)
            const tilt = slope > 2.5 ? 2.5 : slope < -2.5 ? -2.5 : slope, share = 1 / (1 + tilt * tilt), out = 1 / Math.sqrt(q) - 1
            pos[k] += dx * out * share; pos[k + 2] += dz * out * share
            pos[k + 1] += Math.sqrt(dx * dx + dz * dz) * out * tilt * share
          }
          hit = 1
        }
      }
      if (m & (ARM_R | ARM_L)) for (let c = 0; c < 2; c++) {
        if (!(m & armBit[c])) continue
        const pts = arms[c].points
        for (let s = 0; s < 3; s++) {
          const a = pts[s], b = pts[s + 1], ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z
          let t = ((pos[k] - a.x) * ex + (pos[k + 1] - a.y) * ey + (pos[k + 2] - a.z) * ez) / (ex * ex + ey * ey + ez * ez)
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const qx = a.x + ex * t, qy = a.y + ey * t, qz = a.z + ez * t, r = a.r + (b.r - a.r) * t + margin
          const dx = pos[k] - qx, dy = pos[k + 1] - qy, dz = pos[k + 2] - qz, d2 = dx * dx + dy * dy + dz * dz
          if (d2 < r * r && d2 > 1e-12) { const f = r / Math.sqrt(d2); pos[k] = qx + dx * f; pos[k + 1] = qy + dy * f; pos[k + 2] = qz + dz * f; hit = 1 }
        }
      }
      // Trouser legs press against each other at the centre line instead of crossing.
      const side = sides[i]
      if (side && pos[k] * side < .12) { pos[k] = .12 * side; hit = 1 }
      if (pos[k + 1] < .4) { pos[k + 1] = .4; hit = 1 }
      contact[i] = hit
    }

    // A garment cut for another size may start inside this body. Ease every
    // particle out to the skin before the first step; pinned bands (waistband,
    // neckline) stay where that leaves them, stretched if they are too small.
    for (let i = 0; i < n; i++) {
      const k = i * 3, y = pos[k + 1]
      collide(i); pos[k + 1] = y
    }
    contact.fill(0)

    // Advances the simulation by dt seconds.
    sim.step = function (dt = 1 / 60, substeps = 6) {
      const h = dt / substeps, damp = Math.exp(-drag * h), inv = 1 / (h * h), count = rest.length
      const soft = [compliance[0] * inv, compliance[1] * inv, compliance[2] * inv, compliance[3] * inv]
      const held = sim.grab ? sim.grab.index : -1, heldWeight = held >= 0 ? weight[held] : 0
      if (held >= 0) weight[held] = 0
      let fastest = 0
      for (let s = 0; s < substeps; s++) {
        sim.time += h
        const gust = sim.wind ? sim.wind * (.6 + .4 * Math.sin(sim.time * 1.7)) : 0
        for (let i = 0, k = 0; i < n; i++, k += 3) {
          prev[k] = pos[k]; prev[k + 1] = pos[k + 1]; prev[k + 2] = pos[k + 2]
          if (!weight[i]) continue
          vel[k + 1] -= 981 * h
          if (gust) { vel[k + 2] -= gust * h * (1 + .3 * Math.sin(pos[k] * .2 + sim.time * 3)); vel[k] += gust * .25 * h * Math.sin(pos[k + 1] * .15 + sim.time * 2) }
          pos[k] += (vel[k] *= damp) * h; pos[k + 1] += (vel[k + 1] *= damp) * h; pos[k + 2] += (vel[k + 2] *= damp) * h
        }
        if (held >= 0) { const g = held * 3; pos[g] = sim.grab.x; pos[g + 1] = sim.grab.y; pos[g + 2] = sim.grab.z }
        for (let pass = 0; pass < sim.passes; pass++) {
        for (let e = 0; e < count; e++) {
          const a = edges[2 * e], b = edges[2 * e + 1], wa = weight[a], wb = weight[b]
          if (wa + wb === 0) continue
          const ka = a * 3, kb = b * 3, kind = kinds[e]
          const dx = pos[kb] - pos[ka], dy = pos[kb + 1] - pos[ka + 1], dz = pos[kb + 2] - pos[ka + 2]
          const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
          if (len < 1e-7) continue
          const c = len - rest[e]
          if (kind === BEND && c > 0) continue                 // bending only resists folding
          const f = c / (wa + wb + soft[kind]) / len
          pos[ka] += dx * f * wa; pos[ka + 1] += dy * f * wa; pos[ka + 2] += dz * f * wa
          pos[kb] -= dx * f * wb; pos[kb + 1] -= dy * f * wb; pos[kb + 2] -= dz * f * wb
        }
        for (let i = 0, k = 0; i < n; i++, k += 3) {
          if (!weight[i]) continue
          const to = anchor[i]
          if (to >= 0) {
            const t = to * 3, dx = pos[k] - pos[t], dy = pos[k + 1] - pos[t + 1], dz = pos[k + 2] - pos[t + 2]
            const d2 = dx * dx + dy * dy + dz * dz, limit = reach[i] * slack
            if (d2 > limit * limit) { const f = limit / Math.sqrt(d2); pos[k] = pos[t] + dx * f; pos[k + 1] = pos[t + 1] + dy * f; pos[k + 2] = pos[t + 2] + dz * f }
          }
          collide(i)
        }
        }
        const grip = 1 - fabric.friction * .35
        for (let i = 0, k = 0; i < n; i++, k += 3) {
          let vx = (pos[k] - prev[k]) / h, vy = (pos[k + 1] - prev[k + 1]) / h, vz = (pos[k + 2] - prev[k + 2]) / h
          if (contact[i]) { vx *= grip; vy *= grip; vz *= grip }
          const v2 = vx * vx + vy * vy + vz * vz
          if (v2 > 4e6) { const f = 2000 / Math.sqrt(v2); vx *= f; vy *= f; vz *= f }
          vel[k] = vx; vel[k + 1] = vy; vel[k + 2] = vz
          if (v2 > fastest) fastest = v2
        }
      }
      if (held >= 0) weight[held] = heldWeight
      sim.speed = Math.sqrt(fastest)
      return sim.speed
    }

    // Per-particle stretch of the threads that run around the body (0.05 = 5 %
    // longer than cut) and the distance from the cloth to the body in cm.
    // Lengthwise threads are left out: they carry the garment's own weight, which
    // says nothing about whether it is too small.
    sim.measure = function () {
      const strain = new Float32Array(n), count = new Uint8Array(n), gap = new Float32Array(n)
      for (let e = 0; e < rest.length; e++) {
        if (kinds[e] !== WEFT) continue
        const a = edges[2 * e], b = edges[2 * e + 1], ka = a * 3, kb = b * 3
        const s = Math.max(0, Math.hypot(pos[kb] - pos[ka], pos[kb + 1] - pos[ka + 1], pos[kb + 2] - pos[ka + 2]) / rest[e] - 1)
        strain[a] += s; strain[b] += s; count[a]++; count[b]++
      }
      for (let i = 0; i < n; i++) {
        if (count[i]) strain[i] /= count[i]
        const k = i * 3, y = pos[k + 1], m = mask[i]
        let nearest = 40
        for (let c = 0; c < 3; c++) {
          const col = columns[c]
          if (!(m & columnBit[c]) || y < col.y0 || y > col.y1) continue
          const r = col.at(y), q = Math.sqrt(((pos[k] - r.cx) / r.rx) ** 2 + ((pos[k + 2] - r.cz) / r.rz) ** 2)
          nearest = Math.min(nearest, Math.max(0, (q - 1) * Math.min(r.rx, r.rz)))
        }
        for (let c = 0; c < 2; c++) {
          const arm = arms[c]
          if (!(m & armBit[c])) continue
          for (let s = 0; s < 3; s++) {
            const a = arm.points[s], b = arm.points[s + 1], ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z
            const t = clamp(((pos[k] - a.x) * ex + (pos[k + 1] - a.y) * ey + (pos[k + 2] - a.z) * ez) / (ex * ex + ey * ey + ez * ez), 0, 1)
            nearest = Math.min(nearest, Math.max(0, Math.hypot(pos[k] - a.x - ex * t, pos[k + 1] - a.y - ey * t, pos[k + 2] - a.z - ez * t) - lerp(a.r, b.r, t)))
          }
        }
        gap[i] = nearest
      }
      return { strain, gap }
    }
    return sim
  }

  // -------------------------------------------------------------- fit report
  // Compares the cut girth of the garment with the body at bust, waist and hips.
  function fitReport(cloth, body, fabricInput) {
    const fabric = Object.assign({}, FABRICS.wool, fabricInput), out = []
    const tube = cloth.tubes.find(t => t.levels.length && ['skirt', 'pelvis', 'body'].includes(t.name))
    if (!tube) return out
    for (const level of ['chest', 'waist', 'hips']) {
      const y = body.L[level], top = tube.levels[0], bottom = tube.levels[tube.levels.length - 1]
      if (y > top + 1 || y < bottom - 1) continue
      let best = 0
      tube.levels.forEach((v, r) => { if (Math.abs(v - y) < Math.abs(tube.levels[best] - y)) best = r })
      const bodyGirthCm = bodyGirth(body, level), garment = tube.circ[best], ease = garment - bodyGirthCm
      const needed = ease < 0 ? -ease / garment * 100 : 0
      const verdict = needed > fabric.stretch ? 'too-tight' : needed > 0 ? 'stretched' : ease < 2 ? 'close' : ease < 8 ? 'fitted' : ease < 16 ? 'relaxed' : 'loose'
      out.push({ level, body: bodyGirthCm, garment, ease, stretch: needed, verdict })
    }
    return out
  }

  // ------------------------------------------------------------ flat pattern
  // Flat pieces of the garment in cm, each cut into bands so the 2D view can
  // show where the 3D cloth is stretched. Outlines are [x, y] lists, y down.
  function patternPieces(cloth, strain) {
    const pieces = [], p = cloth.design
    const dist = (a, b) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2])
    const rowStrain = (row, from, to) => {
      if (!strain) return 0
      let sum = 0, count = 0
      for (let i = from; i < to; i++) { sum += strain[row[i % row.length]]; count++ }
      return count ? sum / count : 0
    }
    const slantOf = rows => {
      const N = rows[0].length, out = [0]
      for (let r = 1; r < rows.length; r++) out.push(out[r - 1] + dist(rows[r - 1][N >> 2], rows[r][N >> 2]))
      return out
    }
    const panel = (name, count, bands) => pieces.push({
      name, count, kind: 'panel', bands,
      width: Math.max(...bands.map(b => b.x1)) - Math.min(...bands.map(b => b.x0)), height: bands[bands.length - 1].y
    })
    if (cloth.kind === 'trousers') {
      // Seat and leg are one piece: the crotch extension steps out at the fork.
      const pelvis = cloth.tubes[0], leg = cloth.tubes[1], N = pelvis.rows[0].length, NL = leg.rows[0].length
      const rise = slantOf(pelvis.rows), fall = slantOf(leg.rows), inseam = leg.outer + ((NL - leg.outer) >> 1)
      const legWidth = leg.circ[1] / 2, seat = pelvis.circ[pelvis.circ.length - 1] / 4
      for (const front of [true, false]) {
        const bands = []
        pelvis.rows.forEach((row, r) => {
          if (r === pelvis.rows.length - 1) return
          const w = pelvis.circ[r] / 4, x0 = -legWidth / 2 + (seat - w) / 2
          bands.push({ y: rise[r], x0, x1: x0 + w, strain: front ? rowStrain(row, N >> 2, N >> 1) : rowStrain(row, 0, N >> 2) })
        })
        leg.rows.forEach((row, r) => {
          const w = leg.circ[Math.max(1, r)] / 2
          bands.push({ y: rise[rise.length - 1] + fall[r], x0: -w / 2, x1: w / 2, strain: front ? rowStrain(row, leg.outer >> 1, inseam) : rowStrain(row, inseam, NL + (leg.outer >> 1)) })
        })
        panel(front ? 'trouser-front' : 'trouser-back', 2, bands)
      }
      return pieces
    }
    for (const tube of cloth.tubes) {
      if (tube.name === 'sleeveL') continue
      const rows = tube.rows, N = rows[0].length, M = rows.length, slant = slantOf(rows), circ = tube.circ, span = slant[M - 1]
      const make = (name, count, widthOf, from, to) => panel(name, count, rows.map((row, r) => ({ y: slant[r], x0: -widthOf(r) / 2, x1: widthOf(r) / 2, strain: rowStrain(row, from, to) })))
      if (tube.piece === 'sector') {
        // A flared skirt opens flat into a ring sector; two panels make the skirt.
        const angle = (circ[M - 1] - circ[0]) / span / 2, r0 = circ[0] / 2 / angle, r1 = r0 + span
        pieces.push({ name: 'skirt-panel', count: 2, kind: 'sector', angle, r0, r1, bands: rows.map((row, r) => ({ y: slant[r], strain: rowStrain(row, 0, N) })), width: 2 * r1 * Math.sin(angle / 2), height: r1 - r0 * Math.cos(angle / 2) })
      } else if (tube.piece === 'sleeve') {
        make('sleeve', 2, r => circ[r], 0, N)
      } else {
        // Particle 0 is centre back; the front half runs from one side seam to the other.
        const open = r => 1 - 2 * tube.hidden(r) / N
        make(tube.name === 'skirt' ? 'skirt-front' : 'front', 1, r => circ[r] / 2 * open(r), N >> 2, (3 * N) >> 2)
        make(tube.name === 'skirt' ? 'skirt-back' : 'back', 1, r => circ[r] / 2 * open(r), (3 * N) >> 2, N + (N >> 2))
      }
    }
    return pieces
  }

  // ------------------------------------------------------------------ export
  // Wavefront OBJ text for a list of { name, positions, indices } meshes.
  function exportOBJ(meshes) {
    const lines = ['# Haute Couture 3D fitting export (units: cm)']
    let offset = 1
    for (const mesh of meshes) {
      lines.push('o ' + mesh.name)
      for (let i = 0; i < mesh.positions.length; i += 3) lines.push('v ' + mesh.positions[i].toFixed(3) + ' ' + mesh.positions[i + 1].toFixed(3) + ' ' + mesh.positions[i + 2].toFixed(3))
      for (let i = 0; i < mesh.indices.length; i += 3) lines.push('f ' + (mesh.indices[i] + offset) + ' ' + (mesh.indices[i + 1] + offset) + ' ' + (mesh.indices[i + 2] + offset))
      offset += mesh.positions.length / 3
    }
    return lines.join('\n') + '\n'
  }

  const api = {
    DEFAULT_BODY, LIMITS, LEVEL, SIZES, GARMENTS, FABRICS,
    circumference, radiiFor, ellipsePoints, completeBody, sizedBody, makeBody, bodyGirth, bodyMeshes,
    buildGarment, createSim, fitReport, patternPieces, exportOBJ
  }
  root.DrapeCore = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
