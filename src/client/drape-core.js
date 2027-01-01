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

  // Pose angles in degrees. `arm` lifts both arms away from the body, `swing`
  // moves each arm forward (+) or back, `stride` does the same for each leg and
  // `stance` spreads the legs. Index 0 is the wearer's right side (+x).
  const DEFAULT_POSE = { arm: 14, swing: [0, 0], stride: [0, 0], stance: 0 }
  const POSES = {
    a: {}, relaxed: { arm: 7 }, open: { arm: 48 }, t: { arm: 82 },
    stride: { arm: 9, swing: [-15, 15], stride: [15, -15] }, wide: { arm: 24, stance: 9 }
  }
  // One step cycle of walking on the spot; phase runs 0 … 1.
  function walkPose(phase) {
    const s = Math.sin(phase * TAU)
    return { arm: 9, swing: [-16 * s, 16 * s], stride: [15 * s, -15 * s], stance: 0 }
  }
  function blendPose(a, b, t) {
    const A = Object.assign({}, DEFAULT_POSE, a), B = Object.assign({}, DEFAULT_POSE, b), pair = k => [lerp(A[k][0], B[k][0], t), lerp(A[k][1], B[k][1], t)]
    return { arm: lerp(A.arm, B.arm, t), swing: pair('swing'), stride: pair('stride'), stance: lerp(A.stance, B.stance, t) }
  }

  function makeBody(input, poseInput) {
    const pose = Object.assign({}, DEFAULT_POSE, poseInput), RAD = Math.PI / 180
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
    // A leg swings from the hip: its rings stay level and slide forward or sideways.
    legs.forEach((leg, s) => {
      const tz = Math.tan(pose.stride[s] * RAD), tx = Math.tan(pose.stance * RAD) * (s ? -1 : 1)
      if (tz || tx) for (let i = 0; i < leg.n; i++) { const drop = Math.max(0, L.crotch - (leg.y0 + i * STEP)); leg.cz[i] += tz * drop; leg.cx[i] += tx * drop }
    })
    // Each arm is a chain of spheres joined by cones, hanging from the shoulder.
    const rb = b.biceps / TAU, rw = b.wrist / TAU
    const arm = (side, s) => {
      const lift = pose.arm * RAD, swing = pose.swing[s] * RAD
      const d = [side * Math.sin(lift), -Math.cos(lift) * Math.cos(swing), Math.cos(lift) * Math.sin(swing)]
      // u points away from the body, v forward; both are square to the arm.
      const vl = Math.sqrt(1 - d[2] * d[2]), v = [-d[2] * d[0] / vl, -d[2] * d[1] / vl, vl]
      const u = [(v[1] * d[2] - v[2] * d[1]) * side, (v[2] * d[0] - v[0] * d[2]) * side, (v[0] * d[1] - v[1] * d[0]) * side]
      const sx = b.shoulder / 2 - rb * .35, sy = L.shoulder - rb * .9
      const at = (t, r) => ({ x: side * sx + d[0] * t, y: sy + d[1] * t, z: d[2] * t, r })
      return { side, dir: d, u, v, points: [at(0, rb * 1.08), at(b.arm * .3, rb), at(b.arm * .52, rb * .8), at(b.arm, rw), at(b.arm + H * .05, rw * 1.25), at(b.arm + H * .1, rw * .7)] }
    }
    return { spec: b, pose, H, L, torso, legs, arms: [arm(1, 0), arm(-1, 1)], head: { y: H * .936, rx: H * .044, ry: H * .066, rz: H * .052 } }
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
      const u = arm.u, v = arm.v
      const rings = []
      arm.points.forEach((p, i) => {
        const next = arm.points[i + 1]
        rings.push({ c: [p.x, p.y, p.z], u, v, ru: p.r, rv: p.r * (i >= 4 ? .55 : 1) })
        if (next) for (let k = 1; k < 4; k++) {
          const t = k / 4
          rings.push({ c: [lerp(p.x, next.x, t), lerp(p.y, next.y, t), lerp(p.z, next.z, t)], u, v, ru: lerp(p.r, next.r, t), rv: lerp(p.r * (i >= 4 ? .55 : 1), next.r * (i >= 3 ? .55 : 1), t) })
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
    const clone = index => {
      const k = index * 3, copy = add([pos[k], pos[k + 1], pos[k + 2]], pinned[index], mask[index], uv[index * 2], uv[index * 2 + 1], side[index])
      cut[copy] = cut[index]
      return copy
    }
    // rows: arrays of particle indices, all of the same length, forming a tube.
    // opts.splits opens seams: { column, from } unpicks the cloth along one
    // column of particles from row `from` to the hem. The column is doubled, so
    // each edge of the opening keeps its own particles.
    function skin(name, rows, opts = {}) {
      const M = rows.length, N = rows[0].length, hide = opts.hide || (() => false)
      const splits = (opts.splits || []).map(sp => ({ column: sp.column, from: Math.max(1, sp.from), twin: rows.map((row, r) => r >= Math.max(1, sp.from) ? clone(row[sp.column]) : -1) }))
      const left = (r, i) => { for (const sp of splits) if (i === sp.column && r >= sp.from) return sp.twin[r]; return rows[r][i] }
      const crosses = (r, i) => splits.some(sp => i === sp.column && r >= sp.from)
      for (let r = 0; r < M; r++) {
        for (let i = 0; i < N; i++) {
          const n = (i + 1) % N, a = rows[r][i], a2 = left(r, i), b = rows[r][n]
          edge(a2, b, WEFT)
          if (!crosses(r, n)) edge(a2, rows[r][(i + 2) % N], BEND)
          if (r < M - 1) {
            const c = rows[r + 1][i], c2 = left(r + 1, i), d = rows[r + 1][n]
            edge(a, c, WARP); tether(c, a)
            if (c2 !== c) { edge(a2, c2, WARP); tether(c2, a2) }
            edge(a2, d, SHEAR); edge(b, c2, SHEAR)
            if (r < M - 2) {
              edge(a, rows[r + 2][i], BEND)
              const e2 = left(r + 2, i)
              if (e2 !== rows[r + 2][i]) edge(a2, e2, BEND)
            }
            if (!hide(r, i)) { if (opts.flip) tris.push(a2, c2, b, b, c2, d); else tris.push(a2, b, c2, b, d, c2) }
          }
        }
      }
      tubes.push({ name, rows, levels: opts.levels || [], label: opts.label || name, piece: opts.piece || 'tube', outer: opts.outer || 0, hidden: opts.hiddenCount || (() => 0), splits })
      return tubes[tubes.length - 1]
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
    return { add, skin, finish, tether, cut, x: index => pos[index * 3], slide: (index, dx) => { pos[index * 3] += dx } }
  }

  // Arc positions of the N particles of a ring; the seam sits at centre back.
  const around = N => Array.from({ length: N }, (_, i) => i / N - .25)

  // design: { kind, ease, length, flare } plus the optional details
  //   adjust: girth changes in cm at { chest, waist, hips, hem }, and { sleeve,
  //           cuff } for sleeve length and cuff girth (edits made on the pattern)
  //   slit:   cm of the left side seam left open from the hem
  //   neck:   'boat' | 'v' | 'round' for tops and dresses
  //   front:  'closed' | 'open' for jackets and coats; buttons: how many
  function buildGarment(designBody, design) {
    const kind = GARMENTS[design.kind] ? design.kind : 'circle', spec = GARMENTS[kind]
    const body = designBody, L = body.L, H = body.H, b = body.spec
    const ease = design.ease ?? spec.ease, length = clamp(design.length ?? spec.length, spec.range[0], spec.range[1])
    const flare = clamp(design.flare ?? spec.flare, 0, 1)
    const adjust = Object.assign({ chest: 0, waist: 0, hips: 0, hem: 0, sleeve: 0, cuff: 0 }, design.adjust)
    const slit = Math.max(0, design.slit || 0)
    const E = ease / TAU, waistEase = 1.5 / TAU
    const cloth = clothBuilder(), seams = []
    const torsoAt = y => body.torso.at(clamp(y, L.crotch, body.torso.y1))
    // One horizontal row of particles on the ellipse `r`.
    const flatRow = (r, N, pin, mask, v) => {
      const c = circumference(r.rx, r.rz)
      return ellipsePoints(r.rx, r.rz, around(N)).map(([x, z], i) => cloth.add([r.cx + x, r.y, r.cz + z], pin, mask, i / N * c, v))
    }
    const BODY = TORSO | LEG_R | LEG_L
    // Cloth below the waist can brush against the hands and forearms.
    const armsNear = level => level < L.waist - 2 ? ARM_R | ARM_L : 0
    // Extra radius from pattern edits, blended between the levels that exist in this garment.
    const extraAt = (level, hemLevel, points) => {
      const pts = points.filter(p => p[0] > hemLevel + 1).concat([[hemLevel, adjust.hem]])
      if (level >= pts[0][0]) return pts[0][1] / TAU
      for (let i = 0; i < pts.length - 1; i++) if (level >= pts[i + 1][0]) return lerp(pts[i][1], pts[i + 1][1], (pts[i][0] - level) / (pts[i][0] - pts[i + 1][0])) / TAU
      return adjust.hem / TAU
    }
    const column = (rows, i, from = 0, to = rows.length - 1) => { const out = []; for (let r = from; r <= to; r++) out.push(rows[r][i]); return out }
    const rowAt = (levels, level) => { let best = 0; levels.forEach((v, r) => { if (Math.abs(v - level) < Math.abs(levels[best] - level)) best = r }); return best }
    const slitFrom = (levels, hemLevel) => slit > 0 ? Math.max(1, levels.findIndex(v => v <= hemLevel + slit)) : 0

    if (['circle', 'semicircle', 'aline', 'pencil'].includes(kind)) {
      const waist = torsoAt(L.waist), N = kind === 'circle' ? 96 : 72, M = Math.max(8, Math.round(length / 2.4))
      const sin = kind === 'circle' ? 1 : kind === 'semicircle' ? .5 : kind === 'aline' ? .18 + flare * .4 : 0
      const cos = Math.sqrt(1 - sin * sin), rows = [], levels = [], sector = sin > .45, hemLevel = L.waist - length
      for (let r = 0; r <= M; r++) {
        const s = r / M * length, y = L.waist - s * cos, level = L.waist - s
        const fit = lerp(waistEase, E, smooth(s / (L.waist - L.hips)))
        // A flared skirt is one cone, so only its waist can be let out or taken in.
        const extra = sector ? adjust.waist / TAU : extraAt(level, hemLevel, [[L.waist, adjust.waist], [L.hips, adjust.hips]])
        let rx = waist.rx + waistEase + s * sin, rz = waist.rz + waistEase + s * sin, cz = waist.cz
        if (kind === 'pencil' || kind === 'aline') {
          // Follow the body down to the hip, then fall straight (or keep flaring).
          const hip = torsoAt(Math.max(L.hips, L.waist - s))
          rx = Math.max(rx, hip.rx + fit); rz = Math.max(rz, hip.rz + fit); cz = lerp(waist.cz, hip.cz, smooth(s / (L.waist - L.hips)))
        }
        rows.push(flatRow({ y, cx: 0, cz, rx: rx + extra, rz: rz + extra }, N, r === 0, BODY | armsNear(level), s)); levels.push(level)
      }
      const from = sector ? 0 : slitFrom(levels, hemLevel)
      cloth.skin('skirt', rows, { levels, label: 'skirt', piece: sector ? 'sector' : 'panel', splits: from ? [{ column: 3 * N / 4, from }] : [] })
      seams.push({ kind: 'side', points: column(rows, N / 4) }, { kind: 'side', points: column(rows, 3 * N / 4, 0, from ? from : M) })
      return cloth.finish({ kind, ease, length, flare, top: 'waist', seams, details: { zipper: column(rows, 0, 0, rowAt(levels, L.waist - 18)) } })
    }

    if (kind === 'trousers') {
      const N = 64, K = 8, NL = N / 2 + K, crotchY = L.crotch - 1.5, rise = L.waist - crotchY
      const MP = Math.max(5, Math.round(rise / 2.3)), rows = [], levels = []
      for (let r = 0; r <= MP; r++) {
        const y = L.waist - r / MP * rise, ring = torsoAt(y), fit = lerp(waistEase, E, smooth((L.waist - y) / (L.waist - L.hips)))
        const extra = y > L.hips ? lerp(adjust.hips, adjust.waist, (y - L.hips) / (L.waist - L.hips)) / TAU : adjust.hips / TAU
        rows.push(flatRow({ y, cx: 0, cz: ring.cz, rx: ring.rx + fit + extra, rz: ring.rz + fit + extra }, N, r === 0, BODY | armsNear(y), L.waist - y)); levels.push(y)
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
      const hemR = Math.max(3, (21 + flare * 38) * (H / 168) / TAU * 2 + adjust.hem / TAU)
      for (const sideSign of [1, -1]) {
        const leg = body.legs[sideSign > 0 ? 0 : 1], mask = TORSO | (sideSign > 0 ? LEG_R : LEG_L) | ARM_R | ARM_L
        const top = sideSign > 0
          ? [...seat.slice(0, N / 2 + 1), ...seam]
          : [...seat.slice(N / 2), seat[0], ...seam.slice().reverse()]
        const legRows = [top], legLevels = [crotchY], f = (N / 2) / NL
        const thigh = leg.at(crotchY)
        for (let r = 1; r <= ML; r++) {
          const t = r / ML, y = crotchY - t * legLength, under = leg.at(y)
          const rx = Math.max(under.rx + 1.2, lerp(thigh.rx + E * .8 + adjust.hips / TAU * .5, hemR, t)), rz = Math.max(under.rz + 1.2, lerp(thigh.rz + E * .8 + adjust.hips / TAU * .5, hemR, t))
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
        seams.push({ kind: 'side', points: column(rows, sideSign > 0 ? N / 4 : 3 * N / 4).concat(column(legRows, N / 4, 1)) })
        seams.push({ kind: 'inseam', points: column(legRows, N / 2 + K / 2) })
      }
      seams.push({ kind: 'crotch', points: column(rows, N / 2).concat(seam, column(rows, 0).reverse()) })
      return cloth.finish({ kind, ease, length, flare, top: 'waist', seams, details: { zipper: column(rows, N / 2, 0, rowAt(levels, L.waist - 14)), buttons: [rows[0][N / 2]] } })
    }

    // Tops, dresses, jackets and coats hang from the neckline.
    const sleeves = kind === 'jacket' || kind === 'coat', straight = sleeves
    const N = 72, topY = L.neckline, hemY = Math.max(6, L.hps - length), M = Math.max(10, Math.round((topY - hemY) / 2.3))
    const chest = torsoAt(L.chest), waist = torsoAt(L.waist), hips = torsoAt(L.hips)
    const rows = [], levels = []
    for (let r = 0; r <= M; r++) {
      const y = topY - r / M * (topY - hemY), under = torsoAt(y)
      const fit = lerp(.5, E, smooth((topY - y) / (topY - L.armpit)))
      const extra = extraAt(y, hemY, [[L.chest, adjust.chest], [L.waist, adjust.waist], [L.hips, adjust.hips]]) * smooth((topY - y) / (topY - L.armpit))
      let rx = under.rx + fit, rz = under.rz + fit, cz = under.cz
      if (y < L.chest && straight) { rx = Math.max(rx, chest.rx + E - (kind === 'jacket' ? smooth((L.chest - y) / (L.chest - L.waist)) * 1.5 : 0)); rz = Math.max(rz, chest.rz * .94 + E) }
      if (y < L.waist && (kind === 'dress' || kind === 'coat')) {
        const d = (L.waist - y) * (.06 + flare * .5), base = kind === 'coat' ? chest : waist
        rx = Math.max(rx, base.rx + E + d, y < L.hips ? hips.rx + E : 0); rz = Math.max(rz, base.rz + E + d, y < L.hips ? hips.rz + E : 0)
      } else if (y < L.hips) { rx = Math.max(rx, hips.rx + E); rz = Math.max(rz, hips.rz + E) }
      rows.push(flatRow({ y, cx: 0, cz, rx: rx + extra, rz: rz + extra }, N, r === 0, BODY | armsNear(y), topY - y)); levels.push(y)
    }
    // Openings are described by `cut`, a number per particle that is positive
    // inside an opening, so a renderer can trim the cloth along a smooth edge.
    // Sleeveless styles have an oval armhole on each side.
    const armTop = L.shoulder + 1, armBottom = L.armpit - 3.5, armMid = (armTop + armBottom) / 2, armHalf = (armTop - armBottom) / 2, armWide = N * .1
    const armholeAt = (r, i) => {
      if (sleeves) return -1
      const u = Math.min(Math.abs(i - N / 4), Math.abs(i - 3 * N / 4)) / armWide, v = (levels[r] - armMid) / armHalf
      return 1 - u * u - v * v
    }
    // The neckline: a wide boat neck as cut, a V (always on jackets and coats,
    // where it ends at the first button) or a round scoop.
    const neck = sleeves ? 'v' : ['v', 'round'].includes(design.neck) ? design.neck : 'boat'
    const breakY = kind === 'coat' ? lerp(L.chest, L.underbust, .6) : kind === 'jacket' ? lerp(L.underbust, L.waist, .45) : lerp(topY, L.chest, .8)
    const neckWide = N * (sleeves ? .085 : .08), scoop = (topY - L.chest) * .6
    const neckAt = (r, i) => {
      const u = Math.abs(i - N / 2) / neckWide, down = topY - levels[r]
      if (neck === 'v') return 1 - down / (topY - breakY) - u
      if (neck === 'round') return 1 - u * u - (down / scoop) ** 2
      return -1
    }
    const cutAt = (r, i) => Math.max(armholeAt(r, i), neckAt(r, i))
    rows.forEach((row, r) => row.forEach((index, i) => { cloth.cut[index] = cutAt(r, i) }))
    const removed = (r, i) => cutAt(r, i) > 0 && cutAt(r, i + 1) > 0 && cutAt(r + 1, i) > 0 && cutAt(r + 1, i + 1) > 0
    const armholeWidth = r => sleeves ? 0 : armWide * Math.sqrt(Math.max(0, 1 - ((levels[r] - armMid) / armHalf) ** 2))
    const breakRow = rowAt(levels, breakY), open = sleeves && design.front === 'open'
    const splits = []
    if (open) splits.push({ column: N / 2, from: 1 })
    const from = slitFrom(levels, hemY)
    if (from && (kind === 'dress' || kind === 'coat')) splits.push({ column: 3 * N / 4, from })
    const bodyTube = cloth.skin('body', rows, { levels, hide: removed, label: 'body', piece: 'panel', hiddenCount: armholeWidth, splits })
    if (open) {
      // An unbuttoned front is cut to fall open: below the neck each edge
      // hangs a little to its own side, so the layer underneath shows.
      const twin = bodyTube.splits[0].twin, W = 8, dir = Math.sign(cloth.x(rows[1][N / 2 + 2]) - cloth.x(rows[1][N / 2 - 2]))
      for (let r = 1; r <= M; r++) {
        const apart = 3.4 * smooth(r / 12)
        for (let k = 0; k <= W; k++) {
          const f = apart * (1 - k / (W + 1))
          cloth.slide(rows[r][N / 2 - k], -dir * f)
          cloth.slide(k ? rows[r][N / 2 + k] : twin[r], dir * f)
        }
      }
    }
    const underarm = rowAt(levels, sleeves ? L.armpit : armBottom)
    seams.push({ kind: 'side', points: column(rows, N / 4, underarm) }, { kind: 'side', points: column(rows, 3 * N / 4, underarm, splits.some(sp => sp.column === 3 * N / 4) ? from : M) })
    const details = { neck, breakRow, breakAt: (topY - breakY) / (topY - hemY) * M, neckWide, rows, levels }
    if (sleeves) {
      // Buttons run from the break of the lapel towards the hip.
      const count = clamp(Math.round(design.buttons ?? (kind === 'coat' ? 4 : 3)), 0, 8), last = Math.min(M - 2, rowAt(levels, Math.min(L.hips, breakY - 34)))
      details.buttons = open ? [] : Array.from({ length: count }, (_, k) => rows[Math.round(lerp(breakRow + 1, Math.max(breakRow + 1, last), count > 1 ? k / (count - 1) : 0))][N / 2])
      details.placket = column(rows, N / 2, breakRow)
      details.lapel = true
    } else details.zipper = column(rows, 0, 0, rowAt(levels, Math.max(hemY + 4, L.hips + 4)))
    if (sleeves) {
      const NS = 28, sleeveLength = Math.max(12, b.arm * .97 + adjust.sleeve), MS = Math.round(sleeveLength / 2.6), rb = b.biceps / TAU, rw = b.wrist / TAU
      // The sleeve head is a dome over the shoulder; below it the sleeve tapers to the cuff.
      const capR = rb * 1.08 + 1.4 + E * .3, cap = [28, 52, 74].map(deg => deg * Math.PI / 180)
      for (const arm of body.arms) {
        const d = arm.dir, s0 = arm.points[0], u = arm.u, w = arm.v
        const sleeveRows = [], mask = arm.side > 0 ? ARM_R : ARM_L
        let v = 0, last = null
        const ringAt = (along, radius, pin) => {
          if (last) v += Math.hypot(along - last[0], radius - last[1])
          last = [along, radius]
          const row = []
          for (let i = 0; i < NS; i++) {
            const a = i / NS * TAU, ca = Math.cos(a) * radius, sa = Math.sin(a) * radius
            row.push(cloth.add([s0.x + d[0] * along + u[0] * ca + w[0] * sa, s0.y + d[1] * along + u[1] * ca + w[1] * sa, s0.z + d[2] * along + u[2] * ca + w[2] * sa], pin, mask, i / NS * TAU * radius, v))
          }
          sleeveRows.push(row)
        }
        cap.forEach((angle, k) => ringAt(-capR * Math.cos(angle), capR * Math.sin(angle), k === 0))
        for (let r = 0; r <= MS; r++) {
          const t = r / MS
          ringAt(t * sleeveLength, lerp(Math.max(capR, rb + 1.7 + E * .35), Math.max(rw + .6, rw + 1.7 + E * .25 + adjust.cuff / TAU), smooth(t * 1.15)), false)
        }
        cloth.skin(arm.side > 0 ? 'sleeveR' : 'sleeveL', sleeveRows, { flip: arm.side < 0, label: 'sleeve', piece: 'sleeve' })
        seams.push({ kind: 'underarm', points: column(sleeveRows, NS / 2, cap.length) }, { kind: 'armhole', points: sleeveRows[cap.length].concat(sleeveRows[cap.length][0]) })
      }
    }
    return cloth.finish({ kind, ease, length, flare, top: 'neck', seams, details, shoulder: b.shoulder })
  }

  // ------------------------------------------------------------------ solver
  // options.shell: a column (see `envelope`) standing for the garments worn
  // underneath; this cloth rests on it as it does on the body.
  function createSim(cloth, body, fabricInput, options = {}) {
    const fabric = Object.assign({}, FABRICS.wool, fabricInput)
    const n = cloth.n, pos = cloth.pos, prev = new Float32Array(n * 3), vel = new Float32Array(n * 3)
    const contact = new Uint8Array(n), edges = cloth.edges, kinds = cloth.kinds, rest = cloth.rest
    const weight = new Float32Array(n), mask = cloth.mask, sides = cloth.side, anchor = cloth.anchor, reach = cloth.reach
    for (let i = 0; i < n; i++) weight[i] = cloth.pinned[i] ? 0 : 1
    const stretchiness = 4e-7 * Math.pow(Math.max(.5, fabric.stretch), .7)
    const compliance = [stretchiness, stretchiness, stretchiness * (10 + 50 * (1 - fabric.bend)), Math.pow(10, -1.2 - 3.8 * fabric.bend) * Math.sqrt(fabric.gsm / 200)]
    const slack = 1.004 + fabric.stretch * .0012
    const margin = .15 + fabric.thickness, drag = 1.2 + 60 / fabric.gsm
    const armBit = [ARM_R, ARM_L], ARMS = ARM_R | ARM_L
    let columns, columnBit, columnPad, arms, armBox
    const sim = { cloth, fabric, time: 0, speed: 0, wind: 0, grab: null, passes: 2, selfCollide: options.selfCollide !== false, shell: options.shell || null, contacts: 0 }
    // The body may move (poses, walking) and the layers underneath may settle:
    // both are swapped in here without disturbing the cloth.
    sim.setBody = function (next, shell = sim.shell) {
      body = next; sim.shell = shell
      columns = [next.torso, next.legs[0], next.legs[1]]; columnBit = [TORSO, LEG_R, LEG_L]; columnPad = [margin, margin + (shell?.legPad || 0), margin + (shell?.legPad || 0)]
      if (shell) { columns.push(shell); columnBit.push(TORSO); columnPad.push(fabric.thickness) }
      arms = next.arms
      armBox = arms.map(arm => {
        const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
        for (let s = 0; s < 4; s++) {
          const p = arm.points[s], r = p.r + margin
          box[0] = Math.min(box[0], p.x - r); box[1] = Math.min(box[1], p.y - r); box[2] = Math.min(box[2], p.z - r)
          box[3] = Math.max(box[3], p.x + r); box[4] = Math.max(box[4], p.y + r); box[5] = Math.max(box[5], p.z + r)
        }
        return box
      })
    }
    sim.setBody(body)

    function collide(i) {
      const k = i * 3, m = mask[i]
      let hit = 0
      for (let c = 0; c < columns.length; c++) {
        if (!(m & columnBit[c])) continue
        const col = columns[c], y = pos[k + 1]
        if (y < col.y0 || y > col.y1) continue
        const f = (y - col.y0) / STEP, j = Math.min(col.n - 2, f | 0), t = f - j, pad = columnPad[c]
        const cx = col.cx[j] + (col.cx[j + 1] - col.cx[j]) * t, cz = col.cz[j] + (col.cz[j + 1] - col.cz[j]) * t
        const rx = col.rx[j] + (col.rx[j + 1] - col.rx[j]) * t + pad, rz = col.rz[j] + (col.rz[j + 1] - col.rz[j]) * t + pad
        const dx = pos[k] - cx, dz = pos[k + 2] - cz, ax = dx / rx, az = dz / rz, q = ax * ax + az * az
        if (q < 1) {
          if (q < 1e-8) { pos[k + 2] = cz + rz } else {
            // Push out along the surface normal. Where the body slopes (shoulders,
            // under the bust, over the seat) part of the push is vertical, so cloth
            // rests on the body instead of sliding down it.
            // A shell of other garments only pushes sideways: it is no ledge to rest on.
            const slope = c > 2 ? 0 : -(ax * ax * (col.rx[j + 1] - col.rx[j]) + az * az * (col.rz[j + 1] - col.rz[j])) / (q * STEP)
            const tilt = slope > 2.5 ? 2.5 : slope < -2.5 ? -2.5 : slope, share = 1 / (1 + tilt * tilt), out = 1 / Math.sqrt(q) - 1
            pos[k] += dx * out * share; pos[k + 2] += dz * out * share
            pos[k + 1] += Math.sqrt(dx * dx + dz * dz) * out * tilt * share
          }
          hit = 1
        }
      }
      if (m & ARMS) for (let c = 0; c < 2; c++) {
        if (!(m & armBit[c])) continue
        const box = armBox[c]
        if (pos[k] < box[0] || pos[k] > box[3] || pos[k + 1] < box[1] || pos[k + 1] > box[4] || pos[k + 2] < box[2] || pos[k + 2] > box[5]) continue
        const pts = arms[c].points
        for (let s = 0; s < 3; s++) {
          const a = pts[s], b = pts[s + 1], ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z
          let t = ((pos[k] - a.x) * ex + (pos[k + 1] - a.y) * ey + (pos[k + 2] - a.z) * ez) / (ex * ex + ey * ey + ez * ez)
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const qx = a.x + ex * t, qy = a.y + ey * t, qz = a.z + ez * t, r = a.r + (b.r - a.r) * t + margin
          const dx = pos[k] - qx, dy = pos[k + 1] - qy, dz = pos[k + 2] - qz, d2 = dx * dx + dy * dy + dz * dz
          if (d2 >= r * r || d2 < 1e-12) continue
          hit = 1
          // A sleeve wraps the arm. Any other cloth belongs between the arm and
          // the body: on the far side of the arm it is eased back through a
          // little at a time, so a full skirt ends up under the hand and not
          // skewered on the forearm.
          const inward = -arms[c].side * dx
          if (m & TORSO && inward < 0) { pos[k] -= arms[c].side * Math.min(.1, r - Math.sqrt(d2)) } else { const f = r / Math.sqrt(d2); pos[k] = qx + dx * f; pos[k + 1] = qy + dy * f; pos[k + 2] = qz + dz * f }
        }
      }
      // Trouser legs press against each other at the centre line instead of crossing.
      const side = sides[i]
      if (side && pos[k] * side < .12) { pos[k] = .12 * side; hit = 1 }
      if (pos[k + 1] < .4) { pos[k + 1] = .4; hit = 1 }
      contact[i] = hit
    }

    // Cloth against cloth. Every particle is a small ball sized to the weave
    // around it; balls that were far apart in the flat pattern may not overlap.
    // Pairs are looked up once per step in a spatial hash and kept apart in
    // every solver pass. This stops folds, flaps and sleeves from passing
    // through each other, though a coarse mesh can still let a thin fold slip.
    const radius = new Float32Array(n), design = cloth.design
    {
      const sum = new Float32Array(n), links = new Uint8Array(n)
      for (let e = 0; e < rest.length; e++) {
        if (kinds[e] > WARP) continue
        const a = edges[2 * e], b = edges[2 * e + 1]
        sum[a] += rest[e]; sum[b] += rest[e]; links[a]++; links[b]++
      }
      for (let i = 0; i < n; i++) radius[i] = clamp(links[i] ? .5 * sum[i] / links[i] : .6, .35, 1.3)
    }
    const CELL = 3.3, SLACK = 1.1
    let tableSize = 1024; while (tableSize < 2 * n) tableSize *= 2
    const tableMask = tableSize - 1
    const cellStart = new Int32Array(tableSize + 1), cellEntries = new Int32Array(n), cellOf = new Int32Array(n)
    let pairs = new Int32Array(8192), pairGap = new Float32Array(4096), pairCount = 0
    const cellX = new Int32Array(n), cellY = new Int32Array(n), cellZ = new Int32Array(n)
    let pairAge = 0
    function findPairs() {
      cellStart.fill(0)
      for (let i = 0, k = 0; i < n; i++, k += 3) {
        const x = Math.floor(pos[k] / CELL), y = Math.floor(pos[k + 1] / CELL), z = Math.floor(pos[k + 2] / CELL)
        const h = (Math.imul(x, 92837111) ^ Math.imul(y, 689287499) ^ Math.imul(z, 283923481)) & tableMask
        cellX[i] = x; cellY[i] = y; cellZ[i] = z; cellOf[i] = h; cellStart[h]++
      }
      let total = 0
      for (let h = 0; h < tableSize; h++) { total += cellStart[h]; cellStart[h] = total }
      cellStart[tableSize] = total
      for (let i = 0; i < n; i++) cellEntries[--cellStart[cellOf[i]]] = i
      pairCount = 0
      for (let i = 0, k = 0; i < n; i++, k += 3) {
        const x = pos[k], y = pos[k + 1], z = pos[k + 2], ri = radius[i], wi = weight[i]
        const cx = cellX[i], cy = cellY[i], cz = cellZ[i]
        for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (let oz = -1; oz <= 1; oz++) {
          const h = (Math.imul(cx + ox, 92837111) ^ Math.imul(cy + oy, 689287499) ^ Math.imul(cz + oz, 283923481)) & tableMask
          for (let e = cellStart[h], end = cellStart[h + 1]; e < end; e++) {
            const j = cellEntries[e]
            if (j <= i || wi + weight[j] === 0) continue
            const q = j * 3, dx = pos[q] - x, dy = pos[q + 1] - y, dz = pos[q + 2] - z, gap = ri + radius[j], reach = gap + SLACK
            if (dx * dx + dy * dy + dz * dz > reach * reach) continue
            // Neighbours in the pattern are held apart by their threads already.
            const fx = design[q] - design[k], fy = design[q + 1] - design[k + 1], fz = design[q + 2] - design[k + 2]
            if (fx * fx + fy * fy + fz * fz < 4 * gap * gap) continue
            if (pairCount === pairGap.length) {
              const more = new Int32Array(pairs.length * 2), gaps = new Float32Array(pairGap.length * 2)
              more.set(pairs); gaps.set(pairGap); pairs = more; pairGap = gaps
            }
            pairs[2 * pairCount] = i; pairs[2 * pairCount + 1] = j; pairGap[pairCount++] = gap * .85
          }
        }
      }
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
      // Pairs are refreshed every other step; SLACK covers the motion in between.
      if (!sim.selfCollide) pairCount = 0; else if (pairAge++ % 2 === 0) findPairs()
      sim.contacts = 0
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
        for (let p = 0; p < pairCount; p++) {
          const a = pairs[2 * p], b = pairs[2 * p + 1], wa = weight[a], wb = weight[b], ka = a * 3, kb = b * 3, gap = pairGap[p]
          const dx = pos[kb] - pos[ka], dy = pos[kb + 1] - pos[ka + 1], dz = pos[kb + 2] - pos[ka + 2], d2 = dx * dx + dy * dy + dz * dz
          if (d2 >= gap * gap || d2 < 1e-10) continue
          const d = Math.sqrt(d2), f = (gap - d) / d / (wa + wb)
          pos[ka] -= dx * f * wa; pos[ka + 1] -= dy * f * wa; pos[ka + 2] -= dz * f * wa
          pos[kb] += dx * f * wb; pos[kb + 1] += dy * f * wb; pos[kb + 2] += dz * f * wb
          sim.contacts++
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
          if (!(m & armBit[c]) || m & TORSO) continue      // only sleeves are measured against the arms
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
  // Compares the cut girth of the garment with the body at bust, waist and
  // hips. With `strain` (from sim.measure) each row also carries the stretch
  // the simulation actually found in the cloth at that level.
  function fitReport(cloth, body, fabricInput, strain) {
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
      let measured = null
      if (strain) { let sum = 0; for (const i of tube.rows[best]) sum += strain[i]; measured = sum / tube.rows[best].length * 100 }
      const verdict = needed > fabric.stretch ? 'too-tight' : needed > 0 ? 'stretched' : ease < 2 ? 'close' : ease < 8 ? 'fitted' : ease < 16 ? 'relaxed' : 'loose'
      out.push({ level, body: bodyGirthCm, garment, ease, stretch: needed, measured, verdict })
    }
    return out
  }
  // Lengths as worn, read from the draped cloth: where the hem ends against the
  // nearest body landmark, how far the sleeve stops from the wrist and how the
  // shoulder width of the cut compares with the wearer. Offsets are in cm;
  // positive means above the landmark (hem), beyond the wrist or wider.
  function fitLengths(cloth, body) {
    const out = [], p = cloth.pos, L = body.L
    const meanY = row => { let sum = 0; for (const i of row) sum += p[i * 3 + 1]; return sum / row.length }
    const main = cloth.tubes.find(t => ['skirt', 'body'].includes(t.name)) || cloth.tubes.find(t => t.name === 'legR')
    if (main) {
      const hem = meanY(main.rows[main.rows.length - 1])
      const marks = [['waist', L.waist], ['hips', L.hips], ['midThigh', L.midThigh], ['knee', L.knee], ['calf', L.calf], ['ankle', L.ankle], ['floor', 0]]
      let near = marks[0]
      for (const mark of marks) if (Math.abs(mark[1] - hem) < Math.abs(near[1] - hem)) near = mark
      out.push({ key: 'hem', height: hem, landmark: near[0], offset: hem - near[1] })
    }
    const sleeve = cloth.tubes.find(t => t.name === 'sleeveR')
    if (sleeve) {
      const arm = body.arms[0], wrist = arm.points[3], cuff = sleeve.rows[sleeve.rows.length - 1]
      let along = 0
      for (const i of cuff) along += (p[i * 3] - wrist.x) * arm.dir[0] + (p[i * 3 + 1] - wrist.y) * arm.dir[1] + (p[i * 3 + 2] - wrist.z) * arm.dir[2]
      out.push({ key: 'sleeve', landmark: 'wrist', offset: along / cuff.length })
    }
    if (cloth.shoulder) out.push({ key: 'shoulder', landmark: 'shoulder', offset: cloth.shoulder - body.spec.shoulder })
    return out
  }

  // ------------------------------------------------------------------ layers
  // A column that wraps the garments worn underneath: at every height an
  // ellipse as wide and as deep as their cloth, never smaller than the body,
  // plus `pad` cm. An outer garment rests on it, so a coat hangs over a skirt
  // instead of through it. `outer` is the garment that will be worn over it:
  // where that is cut narrower than the layers below, it presses them in.
  // `legPad` is the extra room to leave around each leg for trousers.
  function envelope(cloths, body, pad = .4, outer) {
    // Trouser legs follow the legs, which stride; they are not part of the
    // column. The legs are padded by the room the trousers take instead.
    const LEGS = LEG_R | LEG_L, crotch = body.L.crotch
    const onLeg = (c, i) => c.pos[i * 3 + 1] < crotch && (c.mask[i] & LEGS) !== LEGS && (c.mask[i] & LEGS) !== 0
    let lo = Infinity, hi = -Infinity, room = 0, count = 0
    for (const c of cloths) for (let i = 0; i < c.n; i++) {
      if (!(c.mask[i] & TORSO)) continue
      const x = c.pos[i * 3], y = c.pos[i * 3 + 1], z = c.pos[i * 3 + 2]
      if (onLeg(c, i)) {
        const ring = body.legs[c.mask[i] & LEG_R ? 0 : 1].at(y), q = Math.sqrt(((x - ring.cx) / ring.rx) ** 2 + ((z - ring.cz) / ring.rz) ** 2)
        room += Math.max(0, q - 1) * (ring.rx + ring.rz) / 2; count++
        continue
      }
      if (y < lo) lo = y
      if (y > hi) hi = y
    }
    const legPad = count ? Math.min(6, room / count * 1.3 + pad) : 0
    if (!(hi > lo)) return legPad ? { name: 'shell', y0: 0, y1: -1, n: 2, cx: new Float32Array(2), cz: new Float32Array(2), rx: new Float32Array(2), rz: new Float32Array(2), legPad } : null
    const y0 = Math.max(0, lo - 1), y1 = hi + 1, n = Math.ceil((y1 - y0) / STEP) + 1, SPREAD = 1.6
    const cx = new Float32Array(n), cz = new Float32Array(n), rx = new Float32Array(n), rz = new Float32Array(n)
    const scale = new Float32Array(n), used = new Uint8Array(n)
    for (let j = 0; j < n; j++) {
      const ring = body.torso.at(clamp(y0 + j * STEP, body.L.crotch, body.torso.y1))
      cx[j] = ring.cx; cz[j] = ring.cz; rx[j] = ring.rx; rz[j] = ring.rz
    }
    const each = visit => {
      for (const c of cloths) for (let i = 0; i < c.n; i++) {
        if (!(c.mask[i] & TORSO) || onLeg(c, i)) continue
        const x = c.pos[i * 3], y = c.pos[i * 3 + 1], z = c.pos[i * 3 + 2]
        const from = Math.max(0, Math.ceil((y - SPREAD - y0) / STEP)), to = Math.min(n - 1, Math.floor((y + SPREAD - y0) / STEP))
        for (let j = from; j <= to; j++) visit(j, Math.abs(x - cx[j]), Math.abs(z - cz[j]))
      }
    }
    // First the width and depth of the cloth, then how far its corners stick out of that ellipse.
    each((j, dx, dz) => { used[j] = 1; if (dx > rx[j]) rx[j] = dx; if (dz > rz[j]) rz[j] = dz })
    each((j, dx, dz) => { const q = (dx / rx[j]) ** 2 + (dz / rz[j]) ** 2; if (q > scale[j]) scale[j] = q })
    const tube = outer && outer.tubes.find(t => t.levels.length && ['skirt', 'body'].includes(t.name))
    let last = 0
    for (let j = 0; j < n; j++) {
      // Heights without cloth (between the legs of trousers, say) keep the shape above them.
      if (!used[j]) { rx[j] = rx[last]; rz[j] = rz[last]; continue }
      const k = Math.min(1.25, Math.max(1, Math.sqrt(scale[j])))
      rx[j] = rx[j] * k + pad; rz[j] = rz[j] * k + pad; last = j
      if (tube) {
        const y = y0 + j * STEP, ring = body.torso.at(clamp(y, body.L.crotch, body.torso.y1))
        let row = 0
        tube.levels.forEach((v, r) => { if (Math.abs(v - y) < Math.abs(tube.levels[row] - y)) row = r })
        const room = tube.circ[row] * 1.02 / circumference(rx[j], rz[j])
        if (room < 1) { rx[j] = Math.max(ring.rx + pad, rx[j] * room); rz[j] = Math.max(ring.rz + pad, rz[j] * room) }
      }
    }
    return { name: 'shell', y0, y1, n, cx, cz, rx, rz, legPad }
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
          bands.push({ y: rise[r], x0, x1: x0 + w, level: pelvis.levels[r], strain: front ? rowStrain(row, N >> 2, N >> 1) : rowStrain(row, 0, N >> 2) })
        })
        leg.rows.forEach((row, r) => {
          const w = leg.circ[Math.max(1, r)] / 2
          bands.push({ y: rise[rise.length - 1] + fall[r], x0: -w / 2, x1: w / 2, level: leg.levels[r], strain: front ? rowStrain(row, leg.outer >> 1, inseam) : rowStrain(row, inseam, NL + (leg.outer >> 1)) })
        })
        panel(front ? 'trouser-front' : 'trouser-back', 2, bands)
      }
      return pieces
    }
    for (const tube of cloth.tubes) {
      if (tube.name === 'sleeveL') continue
      const rows = tube.rows, N = rows[0].length, M = rows.length, slant = slantOf(rows), circ = tube.circ, span = slant[M - 1]
      const make = (name, count, widthOf, from, to) => panel(name, count, rows.map((row, r) => ({ y: slant[r], x0: -widthOf(r) / 2, x1: widthOf(r) / 2, level: tube.levels[r], strain: rowStrain(row, from, to) })))
      if (tube.piece === 'sector') {
        // A flared skirt opens flat into a ring sector; two panels make the skirt.
        const angle = (circ[M - 1] - circ[0]) / span / 2, r0 = circ[0] / 2 / angle, r1 = r0 + span
        pieces.push({ name: 'skirt-panel', count: 2, kind: 'sector', angle, r0, r1, bands: rows.map((row, r) => ({ y: slant[r], level: tube.levels[r], strain: rowStrain(row, 0, N) })), width: 2 * r1 * Math.sin(angle / 2), height: r1 - r0 * Math.cos(angle / 2) })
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
    DEFAULT_BODY, DEFAULT_POSE, POSES, LIMITS, LEVEL, SIZES, GARMENTS, FABRICS,
    circumference, radiiFor, ellipsePoints, completeBody, sizedBody, makeBody, walkPose, blendPose, bodyGirth, bodyMeshes,
    buildGarment, createSim, envelope, fitReport, fitLengths, patternPieces, exportOBJ
  }
  root.DrapeCore = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
