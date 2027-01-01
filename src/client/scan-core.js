(function (root) {
  const LEVELS = {
    neck: .135, shoulder: .205, highBust: .255, chest: .29, underbust: .34,
    waist: .43, highHip: .49, hips: .555, upperLeg: .63, knee: .755, calf: .86
  }

  const median = values => {
    const a = values.filter(Number.isFinite).sort((x, y) => x - y)
    if (!a.length) return NaN
    const m = Math.floor(a.length / 2)
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
  }

  function ellipseCircumference(width, depth) {
    const a = Math.max(.1, width / 2), b = Math.max(.1, depth / 2)
    const h = ((a - b) ** 2) / ((a + b) ** 2)
    return Math.PI * (a + b) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h)))
  }

  function foregroundSpans(data, width, height) {
    const rows = []
    const rgb = (x, y) => {
      const k = (y * width + x) * 4
      return [data[k], data[k + 1], data[k + 2]]
    }
    const edge = Math.max(1, Math.min(4, Math.floor(width * .01)))
    for (let y = 0; y < height; y++) {
      const l = rgb(edge, y), r = rgb(width - edge - 1, y)
      let first = -1, last = -1
      for (let x = 0; x < width; x++) {
        const p = rgb(x, y)
        const bg = l.map((v, j) => v + (r[j] - v) * x / width)
        const delta = Math.max(...p.map((v, j) => Math.abs(v - bg[j])))
        if (delta > 38) {
          if (first < 0) first = x
          last = x
        }
      }
      if (first >= 0 && last - first > width * .035) rows.push({ y, left: first, right: last })
    }
    return rows
  }

  function sampleSilhouette(data, width, height) {
    const rows = foregroundSpans(data, width, height)
    if (rows.length < height * .42) return null
    const top = rows[0].y, bottom = rows[rows.length - 1].y, bodyPx = bottom - top
    if (bodyPx < height * .45) return null
    const widths = {}
    for (const [name, fraction] of Object.entries(LEVELS)) {
      const target = top + bodyPx * fraction
      const band = rows.filter(r => Math.abs(r.y - target) < bodyPx * .018)
      widths[name] = median(band.map(r => r.right - r.left))
    }
    const centre = median(rows.map(r => (r.left + r.right) / 2))
    return { top, bottom, bodyPx, centre, widths, coverage: bodyPx / height }
  }

  function imageQuality(data, width, height, silhouette) {
    let sum = 0, sumSq = 0, edges = 0, count = 0
    const step = Math.max(1, Math.floor(Math.max(width, height) / 450))
    for (let y = step; y < height; y += step) {
      for (let x = step; x < width; x += step) {
        const i = (y * width + x) * 4, j = (y * width + x - step) * 4
        const lum = data[i] * .299 + data[i + 1] * .587 + data[i + 2] * .114
        const prev = data[j] * .299 + data[j + 1] * .587 + data[j + 2] * .114
        sum += lum; sumSq += lum * lum; edges += Math.abs(lum - prev); count++
      }
    }
    const variance = count ? sumSq / count - (sum / count) ** 2 : 0
    const sharpness = count ? edges / count : 0
    const score = Math.max(0, Math.min(1,
      (silhouette ? .45 : 0) + Math.min(.25, variance / 5000) + Math.min(.3, sharpness / 32)
    ))
    return { score, sharpness, variance, warnings: [
      ...(!silhouette ? ['NO_SILHOUETTE'] : []),
      ...(silhouette && silhouette.coverage < .65 ? ['SUBJECT_TOO_SMALL'] : []),
      ...(sharpness < 5 ? ['IMAGE_BLUR'] : [])
    ] }
  }

  function detectA4Candidate(data, width, height) {
    const step = Math.max(2, Math.floor(Math.max(width, height) / 320))
    let minX = width, minY = height, maxX = -1, maxY = -1, points = 0
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const i = (y * width + x) * 4
        const hi = Math.min(data[i], data[i + 1], data[i + 2])
        const lo = Math.max(data[i], data[i + 1], data[i + 2]) - hi
        if (hi > 225 && lo < 20) {
          minX = Math.min(minX, x); maxX = Math.max(maxX, x)
          minY = Math.min(minY, y); maxY = Math.max(maxY, y); points++
        }
      }
    }
    if (!points || maxX <= minX || maxY <= minY) return null
    const w = maxX - minX, h = maxY - minY, ratio = Math.max(w, h) / Math.min(w, h)
    if (ratio < 1.25 || ratio > 1.62 || w * h > width * height * .45) return null
    return { x: minX, y: minY, width: w, height: h, longEdgePx: Math.max(w, h), confidence: .45 }
  }

  function analysePixels(data, width, height) {
    const silhouette = sampleSilhouette(data, width, height)
    return {
      silhouette,
      quality: imageQuality(data, width, height, silhouette),
      a4: detectA4Candidate(data, width, height)
    }
  }

  function scaleForView(view, heightCm) {
    const byHeight = heightCm / view.analysis.silhouette.bodyPx
    const a4px = view.a4Pixels || view.analysis.a4?.longEdgePx
    if (!a4px) return { value: byHeight, confidence: .62, warning: 'A4_UNCONFIRMED' }
    const byA4 = 29.7 / a4px
    const delta = Math.abs(byA4 - byHeight) / byHeight
    if (delta > .18) return { value: byHeight, confidence: .45, warning: 'SCALE_CONFLICT' }
    return { value: byHeight * .65 + byA4 * .35, confidence: Math.max(.55, .9 - delta) }
  }

  function measurement(valueCm, confidence, source, warning) {
    const spread = Math.max(.8, valueCm * (1 - confidence) * .16)
    const roundedCm = Math.round(valueCm * 10) / 10
    const rangeCm = [Math.round((valueCm - spread) * 10) / 10, Math.round((valueCm + spread) * 10) / 10]
    return {
      valueCm: roundedCm,
      valueMm: Math.round(roundedCm * 10),
      unit: 'mm',
      confidence: Math.round(confidence * 100) / 100,
      rangeCm,
      rangeMm: rangeCm.map(value => Math.round(value * 10)),
      source, warning: warning || '', confirmed: false
    }
  }

  function estimateMeasurements(views, heightCm) {
    const valid = views.filter(v => v.analysis?.silhouette)
    const fronts = valid.filter(v => ['front', 'back', 'front45', 'back45'].includes(v.type))
    const sides = valid.filter(v => ['right', 'left'].includes(v.type))
    if (!fronts.length || !sides.length) throw new Error('NEED_FRONT_AND_SIDE')
    const scaled = valid.map(v => ({ ...v, scale: scaleForView(v, heightCm) }))
    const widthFor = (name, group) => median(scaled.filter(v => group.includes(v.type))
      .map(v => v.analysis.silhouette.widths[name] * v.scale.value))
    const frontTypes = ['front', 'back'], sideTypes = ['right', 'left']
    const widths = {}, depths = {}, girths = {}
    for (const name of Object.keys(LEVELS)) {
      widths[name] = widthFor(name, frontTypes)
      depths[name] = widthFor(name, sideTypes)
      if (!Number.isFinite(widths[name])) widths[name] = widthFor(name, ['front45', 'back45']) * 1.08
      if (!Number.isFinite(depths[name])) depths[name] = widths[name] * .72
      girths[name] = ellipseCircumference(widths[name], depths[name])
    }
    const quality = median(scaled.map(v => v.analysis.quality.score))
    const scaleConfidence = median(scaled.map(v => v.scale.confidence))
    const confidence = Math.max(.35, Math.min(.9, quality * .55 + scaleConfidence * .45))
    const m = {
      height: measurement(heightCm, 1, 'user'),
      neck: measurement(girths.neck, confidence * .82, 'multiview'),
      highBust: measurement(girths.highBust, confidence * .85, 'multiview'),
      chest: measurement(girths.chest, confidence, 'multiview'),
      underbust: measurement(girths.underbust, confidence * .88, 'multiview'),
      waist: measurement(girths.waist, confidence, 'multiview'),
      highHip: measurement(girths.highHip, confidence * .9, 'multiview'),
      hips: measurement(girths.hips, confidence, 'multiview'),
      upperLeg: measurement(girths.upperLeg, confidence * .78, 'multiview'),
      knee: measurement(girths.knee, confidence * .78, 'multiview'),
      calf: measurement(girths.calf, confidence * .72, 'multiview'),
      shoulderToShoulder: measurement(widths.shoulder * .92, confidence * .82, 'front'),
      waistToHips: measurement(heightCm * .115, confidence * .72, 'landmarks'),
      waistToFloor: measurement(heightCm * .59, confidence * .78, 'landmarks'),
      waistToKnee: measurement(heightCm * .34, confidence * .72, 'landmarks'),
      waistToSeat: measurement(heightCm * .105, confidence * .7, 'landmarks'),
      waistToUpperLeg: measurement(heightCm * .18, confidence * .68, 'landmarks'),
      hpsToWaistBack: measurement(heightCm * .235, confidence * .72, 'landmarks'),
      hpsToWaistFront: measurement(heightCm * .245, confidence * .68, 'landmarks'),
      hpsToBust: measurement(heightCm * .155, confidence * .65, 'landmarks'),
      waistToArmpit: measurement(heightCm * .205, confidence * .7, 'landmarks'),
      bustSpan: measurement(widths.chest * .46, confidence * .6, 'front'),
      shoulderSlope: measurement(13, .45, 'heuristic', 'CONFIRM_ANGLE'),
      biceps: measurement(girths.highBust * .31, confidence * .55, 'heuristic'),
      wrist: measurement(heightCm * .095, .48, 'heuristic'),
      shoulderToWrist: measurement(heightCm * .335, confidence * .62, 'landmarks'),
      crossSeam: measurement(girths.hips * .71, confidence * .58, 'heuristic'),
      crossSeamFront: measurement(girths.hips * .34, confidence * .52, 'heuristic'),
      seatBack: measurement(girths.hips * .53, confidence * .55, 'heuristic'),
      waistBack: measurement(girths.waist * .51, confidence * .55, 'heuristic'),
      kneeWidth: measurement(widths.knee, confidence * .7, 'multiview')
    }
    const warnings = [...new Set(scaled.flatMap(v => [
      ...v.analysis.quality.warnings,
      ...(v.scale.warning ? [v.scale.warning] : [])
    ]))]
    return { version: 1, createdAt: new Date().toISOString(), heightCm, measurements: m, sections: { widths, depths, girths }, warnings }
  }

  function classifyProfile(profile) {
    const m = profile.measurements
    const chest = m.chest.valueCm, waist = m.waist.valueCm, hips = m.hips.valueCm
    if (waist >= .93 * Math.max(chest, hips)) return { index: 2, code: 'apple', reason: 'waist-near-ends' }
    if (hips > chest * 1.08) return { index: 1, code: 'pear', reason: 'hips-over-chest' }
    if (chest > hips * 1.08) return { index: 5, code: 'broad-shoulder', reason: 'chest-over-hips' }
    if (waist < .78 * Math.min(chest, hips)) return { index: 3, code: 'hourglass', reason: 'defined-waist' }
    if (profile.heightCm < 158) return { index: 0, code: 'petite', reason: 'height' }
    if (profile.heightCm > 175) return { index: 6, code: 'tall', reason: 'height' }
    return { index: 4, code: 'straight', reason: 'balanced' }
  }

  function meshRings(profile) {
    const s = profile.sections
    const ring = (name, y) => ({ name, y, rx: s.widths[name] / 2, rz: s.depths[name] / 2 })
    return [
      ring('neck', .88), ring('shoulder', .79), ring('chest', .69), ring('underbust', .62),
      ring('waist', .52), ring('highHip', .45), ring('hips', .37), ring('upperLeg', .27),
      ring('knee', .13), ring('calf', .04)
    ]
  }

  const api = {
    LEVELS, median, ellipseCircumference, foregroundSpans, sampleSilhouette,
    imageQuality, detectA4Candidate, analysePixels, scaleForView,
    estimateMeasurements, classifyProfile, meshRings
  }
  root.ScanCore = api
  Object.assign(root, api)
})(typeof globalThis !== 'undefined' ? globalThis : this)
