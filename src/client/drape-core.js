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
  // moves each arm forward (+) or back, `stride` does the same for each thigh,
  // `knee` bends each knee and `stance` spreads the legs. Index 0 is the
  // wearer's right side (+x).
  const DEFAULT_POSE = { arm: 14, swing: [0, 0], stride: [0, 0], knee: [0, 0], stance: 0 }
  const POSES = {
    a: {}, relaxed: { arm: 7 }, open: { arm: 48 }, t: { arm: 82 },
    stride: { arm: 9, swing: [-15, 15], stride: [17, -13], knee: [8, 0] }, wide: { arm: 24, stance: 9 }
  }
  // One step cycle of walking on the spot; phase runs 0 … 1. Each leg stands
  // for 60 % of the cycle, straight, while its foot travels back along the
  // floor; it then swings forward with the knee bent and the foot off the
  // ground. The arms swing against the legs.
  const STANCE = .6, REACH = 17
  function walkPose(phase) {
    const leg = p => {
      p -= Math.floor(p)
      if (p < STANCE) return [lerp(REACH, -REACH, p / STANCE), 4 * Math.sin(p / STANCE * Math.PI)]
      const u = (p - STANCE) / (1 - STANCE)
      return [lerp(-REACH, REACH, smooth(u)) + 9 * Math.sin(u * Math.PI), 52 * Math.pow(Math.sin(Math.min(1, u * 1.12) * Math.PI), 1.3)]
    }
    const right = leg(phase), left = leg(phase + .5), s = Math.sin((phase - STANCE / 2) * TAU)
    return { arm: 9, swing: [14 * s, -14 * s], stride: [right[0], left[0]], knee: [right[1], left[1]], stance: 0 }
  }
  function blendPose(a, b, t) {
    const A = Object.assign({}, DEFAULT_POSE, a), B = Object.assign({}, DEFAULT_POSE, b), pair = k => [lerp(A[k][0], B[k][0], t), lerp(A[k][1], B[k][1], t)]
    return { arm: lerp(A.arm, B.arm, t), swing: pair('swing'), stride: pair('stride'), knee: pair('knee'), stance: lerp(A.stance, B.stance, t) }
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
    // A leg swings from the hip and bends at the knee. Its rings stay level:
    // the thigh slides forward or sideways under the hip, the shin turns about
    // the knee, which lifts the foot off the floor.
    const legs = [1, -1].map((side, s) => {
      const thigh = pose.stride[s] * RAD, bend = Math.max(0, pose.knee[s]) * RAD, shin = thigh - bend
      const tz = Math.tan(thigh), tx = Math.tan(pose.stance * RAD) * side
      // A straight leg keeps its foot on the floor; a bent one is as long as it is.
      const turn = smooth(bend / .3), rise = lerp(1, Math.cos(shin), turn), slope = lerp(tz, Math.sin(shin), turn)
      const kneeDrop = L.crotch - L.knee, levels = [], rings = legRings(side)
      rings.forEach((ring, i) => {
        const drop = Math.max(0, L.crotch - legLevels[i]), below = Math.max(0, drop - kneeDrop), above = drop - below
        levels.push(i ? legLevels[i] + below * (1 - rise) : 0)
        ring.cz += tz * above + slope * below; ring.cx += tx * drop
        // A limb that leans is cut wider by a level plane.
        if (below > 0) ring.rz /= Math.max(.62, lerp(1, Math.cos(shin), turn))
      })
      // The sole is one ring further down, under the ankle.
      levels[0] = levels[1] - L.ankle * lerp(1, Math.max(.45, Math.cos(shin)), turn)
      rings[0].cz = rings[1].cz + slope * (levels[1] - levels[0]) / Math.max(.45, rise)
      const leg = column(side > 0 ? 'legR' : 'legL', levels, rings)
      leg.foot = { x: rings[0].cx, y: levels[0], z: rings[0].cz, pitch: shin * turn }
      return leg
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
    // The number of rings depends on the stature only, so a pose never changes
    // the size of the mesh: a renderer can update the positions in place.
    const out = [], stack = (col, segments, capTop, span = col.y1 - col.y0) => {
      const rings = [], count = Math.ceil(span / 1.5)
      for (let i = 0; i <= count; i++) rings.push(flat(col.at(lerp(col.y0, col.y1, i / count))))
      return loft(rings, segments, true, capTop)
    }
    out.push(Object.assign({ name: 'torso' }, stack(body.torso, 40, true)))
    body.legs.forEach(leg => {
      out.push(Object.assign({ name: leg.name }, stack(leg, 24, true, body.L.crotch + body.H * .04)))
      // The foot points forward from the ankle and tips with the shin.
      const f = leg.foot, c = Math.cos(f.pitch), sn = Math.sin(f.pitch), foot = ellipsoid([0, 0, 0], body.H * .026, body.H * .018, body.H * .075, 16, 8)
      for (let i = 0; i < foot.positions.length; i += 3) {
        const y = foot.positions[i + 1], z = foot.positions[i + 2] + body.H * .04
        foot.positions[i] += f.x; foot.positions[i + 1] = f.y + body.H * .018 + y * c + z * sn; foot.positions[i + 2] = f.z + z * c - y * sn
      }
      out.push(Object.assign({ name: leg.name + '-foot' }, foot))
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

  const TORSO = 1, LEG_R = 2, LEG_L = 4, ARM_R = 8, ARM_L = 16, LEGS = LEG_R | LEG_L, CUFF = 1.5, CARRY = .6
  const WEFT = 0, WARP = 1, SHEAR = 2, BEND = 3

  // Collects particles, triangles and threads while the tubes are laid out.
  function clothBuilder() {
    const pos = [], pinned = [], mask = [], uv = [], tris = [], edges = [], kinds = [], tubes = [], side = [], cut = []
    // Separate pieces sewn on (collar, lapels): strips of cloth with a number of
    // their own, and riders, particles that are carried along by four others.
    const piece = [], lift = [], strips = [], riders = []
    let part = 0
    // Every free particle is tethered to the pinned particle it hangs from, so a
    // long garment cannot sag like rubber however few solver passes are run.
    const anchor = [], reach = []
    const add = (p, pin, m, u, v, s = 0) => { pos.push(p[0], p[1], p[2]); pinned.push(pin ? 1 : 0); mask.push(m); uv.push(u, v); side.push(s); cut.push(-1); anchor.push(-1); reach.push(0); piece.push(part); lift.push(0); return pinned.length - 1 }
    const edge = (a, b, kind) => { if (a !== b) { edges.push(a, b); kinds.push(kind) } }
    const gap = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2])
    const tether = (child, parent) => {
      if (pinned[child] || anchor[child] >= 0) return
      if (pinned[parent]) { anchor[child] = parent; reach[child] = gap(child, parent) }
      else if (anchor[parent] >= 0) { anchor[child] = anchor[parent]; reach[child] = reach[parent] + gap(child, parent) }
    }
    const clone = index => {
      const k = index * 3, copy = add([pos[k], pos[k + 1], pos[k + 2]], pinned[index], mask[index], uv[index * 2], uv[index * 2 + 1], side[index])
      cut[copy] = cut[index]; piece[copy] = piece[index]; lift[copy] = lift[index]
      return copy
    }
    // lines: arrays of particle indices of the same length, side by side; the
    // first line is the edge the strip is sewn on by. Unlike a tube it has ends.
    function strip(name, lines, opts = {}) {
      const M = lines.length, N = lines[0].length
      for (let r = 0; r < M; r++) for (let i = 0; i < N; i++) {
        const a = lines[r][i]
        if (i < N - 1) edge(a, lines[r][i + 1], WEFT)
        if (i < N - 2) edge(a, lines[r][i + 2], BEND)
        if (r === M - 1) continue
        const c = lines[r + 1][i]
        edge(a, c, WARP); tether(c, a)
        if (r < M - 2) edge(a, lines[r + 2][i], BEND)
        if (i === N - 1) continue
        const b = lines[r][i + 1], d = lines[r + 1][i + 1]
        edge(a, d, SHEAR); edge(b, c, SHEAR)
        if (opts.flip) tris.push(a, c, b, b, c, d); else tris.push(a, b, c, b, d, c)
      }
      strips.push({ name, lines, upright: !!opts.upright })
    }
    // A particle that sits at fixed weights between four others, `lift` cm off their surface.
    const ride = (index, four, weights, lift) => { pinned[index] = 1; riders.push({ index, four, weights, lift }) }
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
        anchor: new Int32Array(anchor), reach: new Float32Array(reach), piece: new Uint8Array(piece), lift: new Float32Array(lift), strips, riders
      }, meta)
    }
    return {
      add, skin, strip, ride, finish, tether, cut, part: number => { part = number }, raise: (index, cm) => { lift[index] = cm; return index },
      x: index => pos[index * 3], at: index => [pos[index * 3], pos[index * 3 + 1], pos[index * 3 + 2]], slide: (index, dx) => { pos[index * 3] += dx }
    }
  }

  // Arc positions of the N particles of a ring; the seam sits at centre back.
  const around = N => Array.from({ length: N }, (_, i) => i / N - .25)

  // design: { kind, ease, length, flare } plus the optional details
  //   adjust: girth changes in cm at { chest, waist, hips, hem }, and { sleeve,
  //           cuff } for sleeve length and cuff girth (edits made on the pattern)
  //   points: extra [height, girth change] pairs added anywhere on the side seam
  //   slit:   cm of the left side seam left open from the hem; slitRight and
  //           vent do the same for the right side seam and the centre back seam
  //   neck:   'boat' | 'v' | 'round' for tops and dresses
  //   front:  'closed' | 'open' for jackets and coats; buttons: how many
  function buildGarment(designBody, design) {
    const kind = GARMENTS[design.kind] ? design.kind : 'circle', spec = GARMENTS[kind]
    const body = designBody, L = body.L, H = body.H, b = body.spec
    const ease = design.ease ?? spec.ease, length = clamp(design.length ?? spec.length, spec.range[0], spec.range[1])
    const flare = clamp(design.flare ?? spec.flare, 0, 1)
    const adjust = Object.assign({ chest: 0, waist: 0, hips: 0, hem: 0, sleeve: 0, cuff: 0 }, design.adjust)
    const unpicked = { left: Math.max(0, design.slit || 0), right: Math.max(0, design.slitRight || 0), back: Math.max(0, design.vent || 0) }
    // Points added to the side seam by hand: each lets the garment out or takes
    // it in at its own height, fading to nothing at the marks on either side.
    const custom = (design.points || []).map(([level, delta]) => [+level, +delta]).filter(pt => Number.isFinite(pt[0]) && pt[1])
    const bumpAt = (level, marks) => {
      if (!custom.length) return 0
      const knots = marks.map(y => [y, 0]).concat(custom).sort((a, b) => b[0] - a[0])
      if (level >= knots[0][0]) return knots[0][1] / TAU
      for (let i = 0; i < knots.length - 1; i++) if (level >= knots[i + 1][0]) return (knots[i][0] === knots[i + 1][0] ? knots[i + 1][1] : lerp(knots[i][1], knots[i + 1][1], (knots[i][0] - level) / (knots[i][0] - knots[i + 1][0]))) / TAU
      return knots[knots.length - 1][1] / TAU
    }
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
    // The first row of an opening that runs `open` cm up a seam from the hem.
    const slitFrom = (levels, hemLevel, open, stop = 1) => open > 0 ? Math.max(stop, levels.findIndex(v => v <= hemLevel + Math.min(open, (levels[0] - hemLevel) * .6))) : 0
    // Seams that can be unpicked: left side, right side, centre back (below any zipper).
    const openings = (levels, hemLevel, N, zipEnd) => [[3 * N / 4, unpicked.left, 1], [N / 4, unpicked.right, 1], [0, unpicked.back, zipEnd + 2]]
      .map(([column, open, stop]) => ({ column, from: slitFrom(levels, hemLevel, open, stop) })).filter(sp => sp.from > 0 && sp.from < levels.length - 1)

    if (['circle', 'semicircle', 'aline', 'pencil'].includes(kind)) {
      const waist = torsoAt(L.waist), N = kind === 'circle' ? 96 : 72, M = Math.max(8, Math.round(length / 2.4))
      const sin = kind === 'circle' ? 1 : kind === 'semicircle' ? .5 : kind === 'aline' ? .18 + flare * .4 : 0
      const cos = Math.sqrt(1 - sin * sin), rows = [], levels = [], sector = sin > .45, hemLevel = L.waist - length
      for (let r = 0; r <= M; r++) {
        const s = r / M * length, y = L.waist - s * cos, level = L.waist - s
        const fit = lerp(waistEase, E, smooth(s / (L.waist - L.hips)))
        // A flared skirt is one cone, so only its waist can be let out or taken in.
        const extra = sector ? adjust.waist / TAU : extraAt(level, hemLevel, [[L.waist, adjust.waist], [L.hips, adjust.hips]]) + bumpAt(level, [L.waist, L.hips, hemLevel].filter(y => y >= hemLevel))
        let rx = waist.rx + waistEase + s * sin, rz = waist.rz + waistEase + s * sin, cz = waist.cz
        if (kind === 'pencil' || kind === 'aline') {
          // Follow the body down to the hip, then fall straight (or keep flaring).
          const hip = torsoAt(Math.max(L.hips, L.waist - s))
          rx = Math.max(rx, hip.rx + fit); rz = Math.max(rz, hip.rz + fit); cz = lerp(waist.cz, hip.cz, smooth(s / (L.waist - L.hips)))
        }
        rows.push(flatRow({ y, cx: 0, cz, rx: rx + extra, rz: rz + extra }, N, r === 0, BODY | armsNear(level), s)); levels.push(level)
      }
      const zipEnd = rowAt(levels, L.waist - 18), splits = sector ? [] : openings(levels, hemLevel, N, zipEnd), endOf = col => splits.find(sp => sp.column === col)?.from ?? M
      cloth.skin('skirt', rows, { levels, label: 'skirt', piece: sector ? 'sector' : 'panel', splits })
      seams.push({ kind: 'side', points: column(rows, N / 4, 0, endOf(N / 4)) }, { kind: 'side', points: column(rows, 3 * N / 4, 0, endOf(3 * N / 4)) })
      return cloth.finish({ kind, ease, length, flare, top: 'waist', seams, details: { zipper: column(rows, 0, 0, zipEnd) } })
    }

    if (kind === 'trousers') {
      const N = 64, K = 8, NL = N / 2 + K, crotchY = L.crotch - 1.5, rise = L.waist - crotchY
      const MP = Math.max(5, Math.round(rise / 2.3)), rows = [], levels = [], marks = [L.waist, L.hips, Math.max(2.5, L.waist - length)]
      for (let r = 0; r <= MP; r++) {
        const y = L.waist - r / MP * rise, ring = torsoAt(y), fit = lerp(waistEase, E, smooth((L.waist - y) / (L.waist - L.hips)))
        const extra = (y > L.hips ? lerp(adjust.hips, adjust.waist, (y - L.hips) / (L.waist - L.hips)) / TAU : adjust.hips / TAU) + bumpAt(y, marks)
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
          const bump = bumpAt(y, marks) * .5
          const rx = Math.max(under.rx + 1.2, lerp(thigh.rx + E * .8 + adjust.hips / TAU * .5, hemR, t) + bump), rz = Math.max(under.rz + 1.2, lerp(thigh.rz + E * .8 + adjust.hips / TAU * .5, hemR, t) + bump)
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
      const extra = (extraAt(y, hemY, [[L.chest, adjust.chest], [L.waist, adjust.waist], [L.hips, adjust.hips]]) + bumpAt(y, [L.armpit, L.chest, L.waist, L.hips, hemY].filter(v => v >= hemY))) * smooth((topY - y) / (topY - L.armpit))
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
    const zipEnd = sleeves ? 0 : rowAt(levels, Math.max(hemY + 4, L.hips + 4)), underarm = rowAt(levels, sleeves ? L.armpit : armBottom)
    const splits = openings(levels, hemY, N, Math.max(zipEnd, underarm)).filter(sp => sp.from > underarm + 1), endOf = col => splits.find(sp => sp.column === col)?.from ?? M
    if (open) splits.push({ column: N / 2, from: 1 })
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
    seams.push({ kind: 'side', points: column(rows, N / 4, underarm, endOf(N / 4)) }, { kind: 'side', points: column(rows, 3 * N / 4, underarm, endOf(3 * N / 4)) })
    const details = { neck, breakRow, breakAt: (topY - breakY) / (topY - hemY) * M, neckWide, rows, levels }
    if (sleeves) {
      // Buttons run from the break of the lapel towards the hip.
      const count = clamp(Math.round(design.buttons ?? (kind === 'coat' ? 4 : 3)), 0, 8), last = Math.min(M - 2, rowAt(levels, Math.min(L.hips, breakY - 34)))
      details.buttons = open ? [] : Array.from({ length: count }, (_, k) => rows[Math.round(lerp(breakRow + 1, Math.max(breakRow + 1, last), count > 1 ? k / (count - 1) : 0))][N / 2])
      details.placket = column(rows, N / 2, breakRow)
      details.lapel = true
    } else details.zipper = column(rows, 0, 0, zipEnd)
    if (sleeves) {
      // Collar and lapels are pieces of their own, sewn on by one edge and
      // free to lie on the jacket. Points on the jacket are found by row and
      // column, between the particles; `side` picks the edge of an open front.
      const twin = open ? bodyTube.splits.find(sp => sp.column === N / 2).twin : null
      const cell = (r, i, side) => twin && r >= 1 && i === N / 2 && side > 0 ? twin[r] : rows[r][(i % N + N) % N]
      const four = (row, col, side) => {
        const r = Math.min(M - 1, Math.max(0, Math.floor(row))), i = side < 0 ? Math.ceil(col) - 1 : Math.floor(col), v = row - r, u = col - i
        return { four: [cell(r, i, side), cell(r, i + 1, side), cell(r + 1, i, side), cell(r + 1, i + 1, side)], weights: [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v] }
      }
      const surface = (row, col, side) => {
        const q = four(row, col, side), out = [0, 0, 0]
        q.four.forEach((index, k) => { const at = cloth.at(index); for (let d = 0; d < 3; d++) out[d] += at[d] * q.weights[k] })
        return out
      }
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      // The way out of the cloth at a point: across the weave, away from the body.
      const outward = (row, col, side) => {
        const a = sub(surface(row, col + .5, side), surface(row, col - .5, side)), b = sub(surface(Math.min(M, row + .5), col, side), surface(Math.max(0, row - .5), col, side))
        const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], at = surface(row, col, side), len = Math.hypot(n[0], n[1], n[2]) || 1
        const sign = n[0] * at[0] + n[2] * (at[2] - torsoAt(at[1]).cz) < 0 ? -1 : 1
        return n.map(v => v * sign / len)
      }
      const lifted = (row, col, side, lift) => { const at = surface(row, col, side), n = outward(row, col, side); return [at[0] + n[0] * lift, at[1] + n[1] * lift, at[2] + n[2] * lift] }
      // Row (between particles) that lies `cm` down column `col` from the neckline.
      const rowDown = (col, cm) => {
        let r = 0, left = cm
        while (r < M - 1) { const d = far(surface(r, col, 0), surface(r + 1, col, 0)); if (d >= left) return r + left / d; left -= d; r++ }
        return r
      }
      // The collar runs round the back of the neck from one end of the V to the
      // other; its inner edge is the neckline itself. Deepest at centre back.
      // It ends where the top of each lapel begins, which leaves the notch between them.
      const wide = kind === 'coat' ? 9 : 7.5, notch = neckWide + wide * .72 / far(cloth.at(rows[0][N / 2 + 8]), cloth.at(rows[0][N / 2 + 9])) + .4
      const first = Math.ceil(N / 2 + notch), lastCol = Math.floor(N / 2 - notch) + N, collar = [[], [], []]
      let along = 0
      cloth.part(1)
      for (let c = first; c <= lastCol; c++) {
        const back = 1 - Math.abs(c - N) / (N / 2 - notch), depth = 3.4 + 1.8 * back * back
        if (c > first) along += far(cloth.at(rows[0][(c - 1) % N]), cloth.at(rows[0][c % N]))
        collar[0].push(rows[0][c % N])
        for (let k = 1; k <= 2; k++) collar[k].push(cloth.raise(cloth.add(lifted(rowDown(c, depth * k / 2), c, 0, .3 + .2 * k), false, TORSO, along * (1 + .12 * k), depth * k / 2), .3 + .2 * k))
      }
      cloth.strip('collar', collar)
      seams.push({ kind: 'collar', points: collar[0] })
      // Each lapel is sewn along the edge of the V, from the first button up
      // to the collar, and turns back over the front of the jacket.
      const STEPS = 10, breakAt = details.breakAt
      for (const side of [1, -1]) {
        const lapel = [[], [], []]
        cloth.part(side > 0 ? 2 : 3)
        for (let k = 0; k <= STEPS; k++) {
          const t = k / STEPS, row = breakAt * (1 - t), inner = N / 2 + side * Math.max(0, neckWide * t - .35)
          const spacing = far(surface(row, inner + side, side), surface(row, inner, side))
          const width = wide * Math.sin(Math.min(1, t * 1.3) * Math.PI / 2) * (t > .8 ? .72 : 1), v = topY - lerp(levels[Math.floor(row)], levels[Math.min(M, Math.floor(row) + 1)], row % 1)
          for (let j = 0; j <= 2; j++) {
            const col = inner + side * width * j / 2 / spacing, lift = j ? .3 + .2 * j : .12
            const index = cloth.raise(cloth.add(lifted(row, col, side, lift), false, TORSO, col * spacing, v), lift)
            if (!j) { const q = four(row, col, side); cloth.ride(index, q.four, q.weights, lift) }
            lapel[j].push(index)
          }
        }
        cloth.strip(side > 0 ? 'lapelR' : 'lapelL', lapel, { flip: side < 0, upright: true })
        seams.push({ kind: 'collar', points: lapel[0] })
      }
      cloth.part(0)
    }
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
    const contact = new Uint8Array(n), before = new Float32Array(n * 3), edges = cloth.edges, kinds = cloth.kinds, rest = cloth.rest
    const weight = new Float32Array(n), mask = cloth.mask, sides = cloth.side, anchor = cloth.anchor, reach = cloth.reach
    for (let i = 0; i < n; i++) weight[i] = cloth.pinned[i] ? 0 : 1
    const stretchiness = 4e-7 * Math.pow(Math.max(.5, fabric.stretch), .7)
    const compliance = [stretchiness, stretchiness, stretchiness * (10 + 50 * (1 - fabric.bend)), Math.pow(10, -1.2 - 3.8 * fabric.bend) * Math.sqrt(fabric.gsm / 200)]
    const slack = 1.004 + fabric.stretch * .0012
    const margin = .15 + fabric.thickness, drag = 1.2 + 60 / fabric.gsm
    const armBit = [ARM_R, ARM_L], ARMS = ARM_R | ARM_L
    // Sewn-on pieces keep their own distance from the body: they lie on the garment.
    const lift = cloth.lift || new Float32Array(n)
    let columns, columnBit, columnPad, arms, armBox, prior = null
    const sim = { cloth, fabric, time: 0, speed: 0, wind: 0, grab: null, passes: 2, calming: 1, drift: 0, motion: 0, selfCollide: options.selfCollide !== false, selfFaces: options.selfFaces !== false, shell: options.shell || null, contacts: 0, faceContacts: 0 }
    // The body may move (poses, walking) and the layers underneath may settle:
    // both are swapped in here without disturbing the cloth.
    sim.setBody = function (next, shell = sim.shell) {
      // Where the body was at the last step: trouser legs are carried along with the legs inside them.
      if (columns && next !== body && !prior) prior = columns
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

    // Particles sewn to the cloth between four others (the fold of a lapel)
    // are carried along with them, a little off the surface.
    const riders = cloth.riders || [], carried = riders.map(rider => {
      const [a, b, c] = rider.four.map(index => index * 3), k = rider.index * 3
      const n = [(pos[b + 1] - pos[a + 1]) * (pos[c + 2] - pos[a + 2]) - (pos[b + 2] - pos[a + 2]) * (pos[c + 1] - pos[a + 1]), (pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]), (pos[b] - pos[a]) * (pos[c + 1] - pos[a + 1]) - (pos[b + 1] - pos[a + 1]) * (pos[c] - pos[a])]
      let x = 0, y = 0, z = 0
      rider.four.forEach((index, q) => { x += pos[index * 3] * rider.weights[q]; y += pos[index * 3 + 1] * rider.weights[q]; z += pos[index * 3 + 2] * rider.weights[q] })
      return (pos[k] - x) * n[0] + (pos[k + 1] - y) * n[1] + (pos[k + 2] - z) * n[2] < 0 ? -1 : 1
    })
    function carry() {
      for (let r = 0; r < riders.length; r++) {
        const { index, four, weights, lift } = riders[r], a = four[0] * 3, b = four[1] * 3, c = four[2] * 3, d = four[3] * 3, k = index * 3
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2]
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, f = carried[r] * lift / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
        pos[k] = pos[a] * weights[0] + pos[b] * weights[1] + pos[c] * weights[2] + pos[d] * weights[3] + nx * f
        pos[k + 1] = pos[a + 1] * weights[0] + pos[b + 1] * weights[1] + pos[c + 1] * weights[2] + pos[d + 1] * weights[3] + ny * f
        pos[k + 2] = pos[a + 2] * weights[0] + pos[b + 2] * weights[1] + pos[c + 2] * weights[2] + pos[d + 2] * weights[3] + nz * f
      }
    }

    function collide(i) {
      const k = i * 3, m = mask[i]
      let hit = 0
      for (let c = 0; c < columns.length; c++) {
        if (!(m & columnBit[c])) continue
        const col = columns[c]
        // A trouser leg rides up with the foot it is on: its hem does not hang
        // below the sole, where the foot would come down beside it.
        if ((m & LEGS) === columnBit[c] && pos[k + 1] < col.y0 + CUFF) pos[k + 1] = col.y0 + CUFF
        const y = pos[k + 1]
        if (y < col.y0 || y > col.y1) continue
        const f = (y - col.y0) / STEP, j = Math.min(col.n - 2, f | 0), t = f - j, pad = columnPad[c] + lift[i]
        if (col.polar) {
          // A shell of other garments pushes straight out: it is no ledge to rest on.
          const dx = pos[k] - (col.cx[j] + (col.cx[j + 1] - col.cx[j]) * t), dz = pos[k + 2] - (col.cz[j] + (col.cz[j + 1] - col.cz[j]) * t)
          const d2 = dx * dx + dz * dz, far = Math.max(col.reach[j], col.reach[j + 1]) + pad
          if (d2 >= far * far) continue
          const g = (Math.atan2(dz, dx) / TAU + .5) * BINS, ga = Math.floor(g), u = g - ga, a = (ga + BINS) % BINS, b = (ga + 1) % BINS
          const R = col.r, lowR = R[j * BINS + a] + (R[j * BINS + b] - R[j * BINS + a]) * u, highR = R[(j + 1) * BINS + a] + (R[(j + 1) * BINS + b] - R[(j + 1) * BINS + a]) * u
          const r = lowR + (highR - lowR) * t + pad
          if (d2 < r * r) {
            if (d2 < 1e-8) pos[k + 2] += r; else { const out = r / Math.sqrt(d2) - 1; pos[k] += dx * out; pos[k + 2] += dz * out }
            hit = 1
          }
          continue
        }
        const cx = col.cx[j] + (col.cx[j + 1] - col.cx[j]) * t, cz = col.cz[j] + (col.cz[j + 1] - col.cz[j]) * t
        const rx = col.rx[j] + (col.rx[j + 1] - col.rx[j]) * t + pad, rz = col.rz[j] + (col.rz[j + 1] - col.rz[j]) * t + pad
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

    // Cloth against cloth, in two ways. Every particle is a small ball sized to
    // the weave around it; balls that were far apart in the flat pattern may
    // not overlap. And every particle is kept on its own side of the triangles
    // of cloth next to it, at the thickness of the fabric, which closes the
    // gaps between the balls. Both kinds of contact are looked up in a spatial
    // hash every other step and enforced in the solver passes. Edges crossing
    // edges are not tested, so two sharp folds can still cut into each other.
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
    // Triangles around every particle, and the particle–triangle contacts in use.
    const tris = cloth.tris, triCount = tris.length / 3, fanStart = new Int32Array(n + 1), fan = new Int32Array(tris.length), seen = new Int32Array(triCount)
    for (let t = 0; t < tris.length; t++) fanStart[tris[t] + 1]++
    for (let i = 0; i < n; i++) fanStart[i + 1] += fanStart[i]
    { const fill = fanStart.slice(0, n); for (let t = 0; t < tris.length; t++) fan[fill[tris[t]]++] = (t / 3) | 0 }
    const piece = cloth.piece || new Uint8Array(n)
    let faces = new Int32Array(8192), faceSide = new Int8Array(4096), faceCount = 0
    // Contacts are solved one after the other, so their order matters. They are
    // sorted after every search: the same contacts then always come in the same
    // order, and resting cloth is not nudged each time the search finds them anew.
    let order = new Float64Array(4096)
    function sortContacts() {
      if (order.length < Math.max(faceCount, pairCount)) order = new Float64Array(2 * Math.max(faceCount, pairCount))
      for (let f = 0; f < faceCount; f++) order[f] = (faces[2 * f] * triCount + faces[2 * f + 1]) * 8 + faceSide[f] + 2
      order.subarray(0, faceCount).sort()
      for (let f = 0; f < faceCount; f++) { const code = order[f] % 8, key = (order[f] - code) / 8, t = key % triCount; faces[2 * f] = (key - t) / triCount; faces[2 * f + 1] = t; faceSide[f] = code - 2 }
      for (let q = 0; q < pairCount; q++) order[q] = pairs[2 * q] * n + pairs[2 * q + 1]
      order.subarray(0, pairCount).sort()
      for (let q = 0; q < pairCount; q++) { const j = order[q] % n, i = (order[q] - j) / n; pairs[2 * q] = i; pairs[2 * q + 1] = j; pairGap[q] = (radius[i] + radius[j]) * .85 }
    }
    // The side a particle was on when it first came near a triangle is remembered
    // for as long as it stays near, so a fold pressed hard cannot flip through.
    let kept = new Map(), keptBefore = new Map()
    // Folds of one piece keep a little air between them; a collar or lapel lies
    // on its garment cloth to cloth.
    // Face contacts start once the garment has had FALL seconds to drop into
    // its folds; before that they would lock the folds as they first collide.
    const FALL = .8
    const skin = 2 * fabric.thickness + .22, NEAR = skin + .9, snug = 2 * fabric.thickness + .06
    // Is particle i near triangle t, and on which side? Pattern neighbours are left out.
    function addFace(i, t) {
      const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2]
      if (a === i || b === i || c === i) return
      const k = i * 3, ka = a * 3, kb = b * 3, kc = c * 3
      const ux = pos[kb] - pos[ka], uy = pos[kb + 1] - pos[ka + 1], uz = pos[kb + 2] - pos[ka + 2]
      const vx = pos[kc] - pos[ka], vy = pos[kc + 1] - pos[ka + 1], vz = pos[kc + 2] - pos[ka + 2]
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nn = nx * nx + ny * ny + nz * nz
      if (nn < 1e-8) return
      const wx = pos[k] - pos[ka], wy = pos[k + 1] - pos[ka + 1], wz = pos[k + 2] - pos[ka + 2]
      const d = (wx * nx + wy * ny + wz * nz) / Math.sqrt(nn)
      if (d > NEAR || d < -NEAR) return
      // Barycentric position of the foot of the perpendicular.
      const bb = ((wy * vz - wz * vy) * nx + (wz * vx - wx * vz) * ny + (wx * vy - wy * vx) * nz) / nn
      const bc = ((uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz) / nn
      if (bb < -.04 || bc < -.04 || bb + bc > 1.04) return
      // A sewn-on piece lies on the garment from its second row on: the row at
      // its sewn edge meets the cloth it is sewn to at the seam itself.
      if (piece[i] !== piece[a] || piece[i] !== piece[b] || piece[i] !== piece[c]) { if (!weight[a] || !weight[b] || !weight[c]) return }
      else for (const q of [ka, kb, kc]) {
        const fx = design[q] - design[k], fy = design[q + 1] - design[k + 1], fz = design[q + 2] - design[k + 2], g = 2 * (radius[i] + radius[q / 3])
        if (fx * fx + fy * fy + fz * fz < g * g) return
      }
      if (faceCount === faceSide.length) { const more = new Int32Array(faces.length * 2), grown = new Int8Array(faceSide.length * 2); more.set(faces); grown.set(faceSide); faces = more; faceSide = grown }
      // A collar or lapel lies on the outside of the garment it is sewn to.
      // Everywhere else the side is the one the particle first came near on.
      const key = i * triCount + t
      let side = piece[i] && !piece[a] && mask[a] & TORSO ? 1 : !piece[i] && piece[a] && mask[i] & TORSO ? -1 : keptBefore.get(key)
      if (!side) { if (d > -.06 && d < .06) return; side = d < 0 ? -1 : 1 }
      kept.set(key, side)
      if (piece[i] !== piece[a]) side *= 2
      faces[2 * faceCount] = i; faces[2 * faceCount + 1] = t; faceSide[faceCount++] = side
    }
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
      pairCount = 0; faceCount = 0
      { const spare = keptBefore; keptBefore = kept; kept = spare; kept.clear() }
      for (let i = 0, k = 0; i < n; i++, k += 3) {
        const x = pos[k], y = pos[k + 1], z = pos[k + 2], ri = radius[i], wi = weight[i]
        const cx = cellX[i], cy = cellY[i], cz = cellZ[i]
        for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (let oz = -1; oz <= 1; oz++) {
          const h = (Math.imul(cx + ox, 92837111) ^ Math.imul(cy + oy, 689287499) ^ Math.imul(cz + oz, 283923481)) & tableMask
          for (let e = cellStart[h], end = cellStart[h + 1]; e < end; e++) {
            const j = cellEntries[e]
            if (j === i || wi + weight[j] === 0) continue
            const q = j * 3, dx = pos[q] - x, dy = pos[q + 1] - y, dz = pos[q + 2] - z, gap = ri + radius[j], reach = gap + SLACK
            if (dx * dx + dy * dy + dz * dz > reach * reach) continue
            // Neighbours in the pattern are held apart by their threads already.
            const apart = piece[i] !== piece[j]
            if (!apart) {
              const fx = design[q] - design[k], fy = design[q + 1] - design[k + 1], fz = design[q + 2] - design[k + 2]
              if (fx * fx + fy * fy + fz * fz < 4 * gap * gap) continue
            }
            // The triangles round a nearby particle are the ones this particle may touch.
            if (wi && sim.selfFaces && sim.time > FALL) for (let f = fanStart[j], end = fanStart[j + 1]; f < end; f++) { const t = fan[f]; if (seen[t] !== i + 1) { seen[t] = i + 1; addFace(i, t) } }
            // Separate pieces (a collar on its jacket) lie on each other as faces only.
            if (j < i || apart) continue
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
    contact.fill(0); carry()

    // Advances the simulation by dt seconds.
    sim.step = function (dt = 1 / 60, substeps = 6) {
      // sim.calming > 1 takes the swing out of cloth that is only settling; where it comes to rest is the same.
      const h = dt / substeps, damp = Math.exp(-drag * sim.calming * h), inv = 1 / (h * h), count = rest.length
      const soft = [compliance[0] * inv, compliance[1] * inv, compliance[2] * inv, compliance[3] * inv]
      const held = sim.grab ? sim.grab.index : -1, heldWeight = held >= 0 ? weight[held] : 0
      if (held >= 0) weight[held] = 0
      // Pairs are refreshed every other step; SLACK covers the motion in between.
      if (!sim.selfCollide) pairCount = faceCount = 0; else if (pairAge++ % 2 === 0) { findPairs(); sortContacts() }
      sim.contacts = 0; sim.faceContacts = 0
      let fastest = 0
      before.set(pos)
      // The legs have moved since the last step. A trouser leg goes most of the
      // way with the leg inside it and is pushed the rest: a shin swings further
      // in one frame than it is wide, and cloth left to be pushed all the way
      // ends up beside the leg instead of round it.
      if (prior) for (let i = 0, k = 0; i < n; i++, k += 3) {
        const own = mask[i] & LEGS
        if (!weight[i] || !own || own === LEGS) continue
        const c = own === LEG_R ? 1 : 2, now = columns[c], was = prior[c], y = pos[k + 1]
        if (y > now.y1) continue
        const f = Math.min(now.n - 1.001, Math.max(0, (y - now.y0) / STEP)), j = f | 0, t = f - j
        const fo = Math.min(was.n - 1.001, Math.max(0, (y - was.y0) / STEP)), jo = fo | 0, to = fo - jo
        pos[k] += CARRY * (now.cx[j] + (now.cx[j + 1] - now.cx[j]) * t - was.cx[jo] - (was.cx[jo + 1] - was.cx[jo]) * to)
        pos[k + 2] += CARRY * (now.cz[j] + (now.cz[j + 1] - now.cz[j]) * t - was.cz[jo] - (was.cz[jo + 1] - was.cz[jo]) * to)
      }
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
        if (riders.length) carry()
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
        for (let f = 0; f < faceCount; f++) {
          const i = faces[2 * f], t = faces[2 * f + 1], a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2], k = i * 3, ka = a * 3, kb = b * 3, kc = c * 3
          const ux = pos[kb] - pos[ka], uy = pos[kb + 1] - pos[ka + 1], uz = pos[kb + 2] - pos[ka + 2]
          const vx = pos[kc] - pos[ka], vy = pos[kc + 1] - pos[ka + 1], vz = pos[kc + 2] - pos[ka + 2]
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
          const nn = nx * nx + ny * ny + nz * nz
          if (nn < 1e-8) continue
          const wx = pos[k] - pos[ka], wy = pos[k + 1] - pos[ka + 1], wz = pos[k + 2] - pos[ka + 2], len = Math.sqrt(nn)
          const across = faceSide[f] > 1 || faceSide[f] < -1, side = faceSide[f] > 0 ? 1 : -1
          const depth = (across ? snug : skin) - side * (wx * nx + wy * ny + wz * nz) / len
          if (depth <= 0 || depth > skin + .8) continue
          const bb = ((wy * vz - wz * vy) * nx + (wz * vx - wx * vz) * ny + (wx * vy - wy * vx) * nz) / nn
          const bc = ((uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz) / nn, ba = 1 - bb - bc
          if (ba < -.05 || bb < -.05 || bc < -.05) continue
          const wi = weight[i], wa = weight[a] * ba, wb = weight[b] * bb, wc = weight[c] * bc, total = wi + wa * ba + wb * bb + wc * bc
          if (total < 1e-6) continue
          // Three quarters of the way per pass: a particle caught between several triangles is not thrown back and forth.
          const push = .75 * side * depth / total / len
          nx *= push; ny *= push; nz *= push
          pos[k] += nx * wi; pos[k + 1] += ny * wi; pos[k + 2] += nz * wi
          pos[ka] -= nx * wa; pos[ka + 1] -= ny * wa; pos[ka + 2] -= nz * wa
          pos[kb] -= nx * wb; pos[kb + 1] -= ny * wb; pos[kb + 2] -= nz * wb
          pos[kc] -= nx * wc; pos[kc + 1] -= ny * wc; pos[kc + 2] -= nz * wc
          sim.faceContacts++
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
      // speed: the fastest a particle went within the step, in cm/s. drift: how
      // fast the fastest particle got anywhere over the whole step, which leaves
      // out cloth trembling on the spot. motion: the same for the cloth as a
      // whole (root mean square), which a few restless particles barely raise.
      let furthest = 0, energy = 0
      for (let k = 0; k < n * 3; k += 3) {
        const dx = pos[k] - before[k], dy = pos[k + 1] - before[k + 1], dz = pos[k + 2] - before[k + 2], d2 = dx * dx + dy * dy + dz * dz
        energy += d2
        if (d2 > furthest) furthest = d2
      }
      sim.drift = Math.sqrt(furthest) / dt; sim.motion = Math.sqrt(energy / n) / dt
      if (held >= 0) weight[held] = heldWeight
      sim.speed = Math.sqrt(fastest)
      prior = null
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
  // Garments worn together are kept apart through polar maps: for every half
  // centimetre of height, a radius for each of BINS directions around the
  // torso. Folds run down a garment, so such a map follows them closely.
  const BINS = 64, SPREAD = 1.6
  const binOf = (dx, dz) => (Math.atan2(dz, dx) / TAU + .5) * BINS
  // Trouser legs follow the legs, which stride; they are kept out of the maps.
  const onLeg = (cloth, i, crotch) => { const legs = cloth.mask[i] & (LEG_R | LEG_L); return cloth.pos[i * 3 + 1] < crotch && legs !== 0 && legs !== (LEG_R | LEG_L) }
  function polarGrid(cloths, body, start, pick, visibleOnly) {
    const crotch = body.L.crotch
    let lo = Infinity, hi = -Infinity
    for (const c of cloths) for (let i = 0; i < c.n; i++) {
      if (!(c.mask[i] & TORSO) || onLeg(c, i, crotch) || (visibleOnly && c.cut[i] > 0)) continue
      const y = c.pos[i * 3 + 1]
      if (y < lo) lo = y
      if (y > hi) hi = y
    }
    if (!(hi > lo)) return null
    const y0 = Math.max(0, lo - 1), y1 = hi + 1, n = Math.ceil((y1 - y0) / STEP) + 1
    const cx = new Float32Array(n), cz = new Float32Array(n), r = new Float32Array(n * BINS).fill(start), used = new Uint8Array(n)
    for (let j = 0; j < n; j++) { const ring = body.torso.at(clamp(y0 + j * STEP, crotch, body.torso.y1)); cx[j] = ring.cx; cz[j] = ring.cz }
    for (const c of cloths) for (let i = 0; i < c.n; i++) {
      if (!(c.mask[i] & TORSO) || onLeg(c, i, crotch) || (visibleOnly && c.cut[i] > 0)) continue
      const x = c.pos[i * 3], y = c.pos[i * 3 + 1], z = c.pos[i * 3 + 2]
      // Visible cloth covers what is above its hem, not what hangs out below it.
      const from = Math.max(0, Math.ceil((y - (visibleOnly ? .3 : SPREAD) - y0) / STEP)), to = Math.min(n - 1, Math.floor((y + (visibleOnly ? 2 * SPREAD : SPREAD) - y0) / STEP))
      for (let j = from; j <= to; j++) {
        const dx = x - cx[j], dz = z - cz[j], d = Math.sqrt(dx * dx + dz * dz), f = Math.floor(binOf(dx, dz)), a = j * BINS + (f + BINS) % BINS, b = j * BINS + (f + 1 + BINS) % BINS
        used[j] = 1; r[a] = pick(r[a], d); r[b] = pick(r[b], d)
      }
    }
    return { y0, y1, n, cx, cz, r, used }
  }
  // Radius of the body itself in the direction of bin `a`.
  const ringRadius = (ring, a) => { const t = (a / BINS - .5) * TAU, c = Math.cos(t) / ring.rx, s = Math.sin(t) / ring.rz; return 1 / Math.sqrt(c * c + s * s) }
  const perimeter = (r, at) => {
    let sum = 0
    const cosStep = Math.cos(TAU / BINS)
    for (let a = 0; a < BINS; a++) { const p = r[at + a], q = r[at + (a + 1) % BINS]; sum += Math.sqrt(Math.max(0, p * p + q * q - 2 * p * q * cosStep)) }
    return sum
  }

  // The shell an outer garment rests on: the outline of the garments worn
  // underneath, never smaller than the body, plus `pad` cm, with narrow
  // valleys between folds bridged. `outer` is the garment that will be worn
  // over it: where that is cut narrower than the layers below, it presses
  // them in. `legPad` is the extra room to leave around each leg for trousers.
  function envelope(cloths, body, pad = .4, outer) {
    const crotch = body.L.crotch
    let room = 0, count = 0
    for (const c of cloths) for (let i = 0; i < c.n; i++) {
      if (!(c.mask[i] & TORSO) || !onLeg(c, i, crotch)) continue
      const ring = body.legs[c.mask[i] & LEG_R ? 0 : 1].at(c.pos[i * 3 + 1])
      room += Math.max(0, Math.sqrt(((c.pos[i * 3] - ring.cx) / ring.rx) ** 2 + ((c.pos[i * 3 + 2] - ring.cz) / ring.rz) ** 2) - 1) * (ring.rx + ring.rz) / 2; count++
    }
    const legPad = count ? Math.min(6, room / count * 1.3 + pad) : 0
    const grid = polarGrid(cloths, body, 0, Math.max, false)
    if (!grid) return legPad ? { name: 'shell', polar: true, y0: 0, y1: -1, n: 2, cx: new Float32Array(2), cz: new Float32Array(2), r: new Float32Array(2 * BINS), reach: new Float32Array(2), legPad } : null
    const { y0, n, r, used } = grid, base = new Float32Array(BINS), a1 = new Float32Array(BINS), a2 = new Float32Array(BINS), reach = new Float32Array(n)
    const tube = outer && outer.tubes.find(t => t.levels.length && ['skirt', 'body'].includes(t.name)), W = 3
    let last = -1
    for (let j = 0; j < n; j++) {
      const at = j * BINS, y = y0 + j * STEP
      // Heights without cloth (between the legs of trousers, say) keep the shape above them.
      if (!used[j]) { if (last >= 0) r.copyWithin(at, last * BINS, last * BINS + BINS); else for (let a = 0; a < BINS; a++) r[at + a] = 0; reach[j] = last >= 0 ? reach[last] : 0; continue }
      const ring = body.torso.at(clamp(y, crotch, body.torso.y1))
      for (let a = 0; a < BINS; a++) { base[a] = ringRadius(ring, a); r[at + a] = Math.max(r[at + a], base[a]) }
      // Close the gaps between folds: widen every peak by W bins, then take the widening back.
      for (let a = 0; a < BINS; a++) { let m = 0; for (let w = -W; w <= W; w++) m = Math.max(m, r[at + (a + w + BINS) % BINS]); a1[a] = m }
      for (let a = 0; a < BINS; a++) { let m = Infinity; for (let w = -W; w <= W; w++) m = Math.min(m, a1[(a + w + BINS) % BINS]); a2[a] = m }
      for (let a = 0; a < BINS; a++) r[at + a] = Math.max(r[at + a], (a2[(a + BINS - 1) % BINS] + 2 * a2[a] + a2[(a + 1) % BINS]) / 4) + pad
      if (tube) {
        let row = 0
        tube.levels.forEach((v, k) => { if (Math.abs(v - y) < Math.abs(tube.levels[row] - y)) row = k })
        const limit = tube.circ[row] * 1.02
        if (perimeter(r, at) > limit) {
          // Shrink what stands out from the body until the outer garment goes round it.
          for (let a = 0; a < BINS; a++) a1[a] = r[at + a] - base[a] - pad
          let lo = 0, hi = 1
          for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; for (let a = 0; a < BINS; a++) r[at + a] = base[a] + pad + a1[a] * mid; if (perimeter(r, at) > limit) hi = mid; else lo = mid }
          for (let a = 0; a < BINS; a++) r[at + a] = base[a] + pad + a1[a] * lo
        }
      }
      let far = 0
      for (let a = 0; a < BINS; a++) far = Math.max(far, r[at + a])
      reach[j] = far; last = j
    }
    return { name: 'shell', polar: true, y0, y1: grid.y1, n, cx: grid.cx, cz: grid.cz, r, reach, legPad }
  }

  // How far out the visible cloth of a garment lies in every direction, for
  // hiding what is worn underneath. Directions without cloth (an open front,
  // a neckline) are left open.
  function cover(cloth, body) {
    const grid = polarGrid([cloth], body, Infinity, Math.min, true)
    return grid && { y0: grid.y0, y1: grid.y1, n: grid.n, cx: grid.cx, cz: grid.cz, r: grid.r }
  }
  // For every particle of `cloth`, how many cm it stands out beyond the
  // garments in `covers` (positive: it pokes through and should not be drawn).
  function pokeThrough(cloth, body, covers, out, margin = .2) {
    const crotch = body.L.crotch, p = cloth.pos
    for (let i = 0; i < cloth.n; i++) {
      let worst = -1
      if (cloth.mask[i] & TORSO && !onLeg(cloth, i, crotch)) for (const c of covers) {
        const y = p[i * 3 + 1]
        if (!c || y < c.y0 || y > c.y1) continue
        const fj = (y - c.y0) / STEP, j = Math.min(c.n - 2, fj | 0), tj = fj - j
        const dx = p[i * 3] - lerp(c.cx[j], c.cx[j + 1], tj), dz = p[i * 3 + 2] - lerp(c.cz[j], c.cz[j + 1], tj)
        const f = binOf(dx, dz), fa = Math.floor(f), ta = f - fa, a = (fa + BINS) % BINS, b = (fa + 1 + BINS) % BINS
        const r00 = c.r[j * BINS + a], r01 = c.r[j * BINS + b], r10 = c.r[(j + 1) * BINS + a], r11 = c.r[(j + 1) * BINS + b]
        // Next to an opening or below the hem the cloth underneath shows.
        if (r00 === Infinity || r01 === Infinity || r10 === Infinity || r11 === Infinity) continue
        worst = Math.max(worst, Math.sqrt(dx * dx + dz * dz) - lerp(lerp(r00, r01, ta), lerp(r10, r11, ta), tj) + margin)
      }
      out[i] = worst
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
    // Collar and lapels open flat from the edge they are sewn on by: that
    // edge is laid out straight, the free edge at its own depth and length.
    for (const strip of cloth.strips || []) {
      if (strip.name === 'lapelL') continue
      const lines = strip.lines, B = lines[0].length, lengthOf = line => { const out = [0]; for (let i = 1; i < B; i++) out.push(out[i - 1] + dist(line[i - 1], line[i])); return out }
      const inner = lengthOf(lines[0]), outer = lengthOf(lines[lines.length - 1]), half = inner[B - 1] / 2, grow = outer[B - 1] / inner[B - 1]
      const sewn = inner.map(x => [x - half, 0]), free = inner.map((x, i) => { let depth = 0; for (let r = 1; r < lines.length; r++) depth += dist(lines[r - 1][i], lines[r][i]); return [(x - half) * (strip.upright ? 1 : grow), depth] })
      const flat = sewn.concat(free.reverse()), points = strip.upright ? flat.map(([x, y]) => [y, half - x]) : flat
      const xs = points.map(pt => pt[0]), ys = points.map(pt => pt[1]), x0 = (Math.min(...xs) + Math.max(...xs)) / 2
      let stretch = 0
      if (strain) { for (const line of lines) for (const i of line) stretch += strain[i]; stretch /= lines.length * B }
      pieces.push({ name: strip.name === 'collar' ? 'collar' : 'lapel', count: strip.name === 'collar' ? 1 : 2, kind: 'outline', sewn: B, points: points.map(([x, y]) => [x - x0, y - Math.min(...ys)]), bands: [], strain: stretch, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) })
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
    buildGarment, createSim, envelope, cover, pokeThrough, fitReport, fitLengths, patternPieces, exportOBJ
  }
  root.DrapeCore = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
