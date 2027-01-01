import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import * as THREE from 'three'
import { Sandy } from '@freesewing/sandy'
import { Penelope } from '@freesewing/penelope'
import { Bella } from '@freesewing/bella'
import { Titan } from '@freesewing/titan'
import adviceData from '../data/design-advice.json'
import { mountDrape } from './drape-studio.js'
import { mountColorStage } from './color-stage.js'
import { text, fill, language, loadWords } from './words.js'

const core = globalThis.ScanCore
const runtime = () => globalThis.FormStyleRuntime || {}
// The six photo views; the first three are required.
const viewDefs = () => [
  ['front', text('正面', 'Front', 'Front view'), true],
  ['right', text('右侧', 'Right side', 'Right side view'), true],
  ['back', text('背面', 'Back', 'Back view'), true],
  ['left', text('左侧', 'Left side', 'Left side view'), false],
  ['front45', text('前 45°', 'Front 45°', 'Front 45° view'), false],
  ['back45', text('后 45°', 'Back 45°', 'Back 45° view'), false]
]
// Where a measurement comes from, as named by scan-core.
const sourceName = source => ({
  user: text('手动输入', 'entered by hand'), multiview: text('多视图', 'multi-view'), front: text('正面照', 'front photo'),
  landmarks: text('按身高比例', 'from height'), heuristic: text('经验估算', 'rule of thumb')
}[source] || source)
const state = {
  views: new Map(), profile: null, classification: null, pose: null,
  worker: null, jobs: new Map(), renderer: null, scene: null, animation: 0,
  avatarGroup: null, avatarMaterial: null, patternUrl: '', patternSvg: '', mounted: false
}

const esc = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]))

async function initPose() {
  if (state.pose) return state.pose
  const vision = await FilesetResolver.forVisionTasks('./models/mediapipe/wasm')
  state.pose = await PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: './models/pose_landmarker_lite.task', delegate: 'GPU' },
    runningMode: 'IMAGE', numPoses: 1,
    minPoseDetectionConfidence: .45, minPosePresenceConfidence: .45,
    minTrackingConfidence: .45, outputSegmentationMasks: false
  })
  return state.pose
}

function initWorker() {
  if (state.worker) return state.worker
  const worker = new Worker('scan-worker.js')
  worker.onmessage = event => {
    const job = state.jobs.get(event.data.id)
    if (!job) return
    state.jobs.delete(event.data.id)
    event.data.ok ? job.resolve(event.data.analysis) : job.reject(new Error(event.data.error))
    updateScanActions()
  }
  state.worker = worker
  return worker
}

function analyseInWorker(imageData, width, height) {
  const id = crypto.randomUUID()
  const worker = initWorker()
  return new Promise((resolve, reject) => {
    state.jobs.set(id, { resolve, reject })
    worker.postMessage({ id, action: 'analyse', imageData: imageData.data, width, height }, [imageData.data.buffer])
    updateScanActions()
  })
}

function cancelAnalysis(reason = 'CANCELLED') {
  if (state.worker) state.worker.terminate()
  state.worker = null
  for (const job of state.jobs.values()) job.reject(new Error(reason))
  state.jobs.clear()
  for (const view of state.views.values()) {
    if (view.processing) { view.processing = false; view.error = reason }
  }
  updateScanActions()
}

function poseQuality(result) {
  const lm = result?.landmarks?.[0]
  if (!lm) return { score: 0, warnings: ['POSE_NOT_FOUND'] }
  const ids = [0, 11, 12, 23, 24, 27, 28]
  const visible = ids.filter(i => (lm[i]?.visibility ?? 1) > .45).length / ids.length
  const centred = Math.abs(((lm[23].x + lm[24].x) / 2) - .5) < .18
  const upright = Math.abs(lm[11].y - lm[12].y) < .06 && Math.abs(lm[23].y - lm[24].y) < .06
  return {
    score: Math.max(0, Math.min(1, visible * .7 + (centred ? .15 : 0) + (upright ? .15 : 0))),
    warnings: [...(visible < .85 ? ['BODY_CROPPED'] : []), ...(!centred ? ['NOT_CENTRED'] : []), ...(!upright ? ['POSE_TILTED'] : [])],
    landmarks: lm
  }
}

function drawOverlay(canvas, view) {
  const ctx = canvas.getContext('2d')
  const a4 = view.analysis?.a4
  if (a4) {
    ctx.strokeStyle = '#c78a22'; ctx.lineWidth = Math.max(2, canvas.width / 400)
    ctx.strokeRect(a4.x, a4.y, a4.width, a4.height)
  }
  const lm = view.pose?.landmarks
  if (lm) {
    ctx.fillStyle = '#8f1737'
    for (const p of lm) {
      if ((p.visibility ?? 1) < .45) continue
      ctx.beginPath(); ctx.arc(p.x * canvas.width, p.y * canvas.height, Math.max(2, canvas.width / 240), 0, Math.PI * 2); ctx.fill()
    }
  }
}

function statusFor(view) {
  if (!view) return text('等待照片', 'Waiting for a photo')
  if (view.processing) return text('分析中…', 'Analysing…')
  if (view.error) return text('无法分析', 'Could not analyse')
  const q = view.analysis?.quality?.score || 0
  const calibrated = !!view.a4Pixels
  return (q > .55 ? text('质量通过', 'Quality passed') : text('需检查', 'Check the photo')) +
    ' · ' + (calibrated ? text('已标定', 'Calibrated') : text('需标定 A4', 'A4 not calibrated'))
}

function refreshSlot(type) {
  const card = document.querySelector(`[data-view="${type}"]`)
  if (!card) return
  const view = state.views.get(type)
  card.classList.toggle('ready', !!view?.analysis)
  card.classList.toggle('warn', !!view && (!view.a4Pixels || (view.analysis?.quality?.score || 0) < .55))
  card.querySelector('.scan-status').textContent = statusFor(view)
  card.querySelector('.calibrate').hidden = !view?.analysis
  card.querySelector('.remove-view').hidden = !view
}

async function loadView(type, file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20e6) {
    throw new Error('FILE_INVALID')
  }
  const card = document.querySelector(`[data-view="${type}"]`)
  const canvas = card.querySelector('canvas')
  const view = { type, fileName: file.name, processing: true, clicks: [] }
  state.views.set(type, view); refreshSlot(type)
  const url = URL.createObjectURL(file)
  try {
    const img = new Image(); img.src = url; await img.decode()
    const max = 1600, scale = Math.min(1, max / Math.max(img.width, img.height))
    canvas.width = Math.max(1, Math.round(img.width * scale))
    canvas.height = Math.max(1, Math.round(img.height * scale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const posePromise = initPose().then(p => p.detect(canvas)).catch(() => null)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const [analysis, poseResult] = await Promise.all([
      analyseInWorker(pixels, canvas.width, canvas.height), posePromise
    ])
    view.analysis = analysis
    view.pose = poseQuality(poseResult)
    view.a4Pixels = analysis.a4?.longEdgePx || 0
    view.processing = false
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    drawOverlay(canvas, view)
  } catch (error) {
    view.processing = false; view.error = error.message || 'ANALYSIS_FAILED'
  } finally {
    URL.revokeObjectURL(url); refreshSlot(type); updateScanActions()
  }
}

function removeView(type) {
  if (state.views.get(type)?.processing) cancelAnalysis()
  state.views.delete(type)
  const card = document.querySelector(`[data-view="${type}"]`)
  const canvas = card.querySelector('canvas')
  canvas.width = canvas.height = 1
  card.querySelector('input').value = ''
  refreshSlot(type); updateScanActions()
}

function startCalibration(type) {
  const card = document.querySelector(`[data-view="${type}"]`)
  const canvas = card.querySelector('canvas'), view = state.views.get(type)
  if (!view) return
  view.clicks = []
  card.querySelector('.scan-status').textContent = text('请依次点击 A4 四角', 'Click the four A4 corners')
  const click = event => {
    const r = canvas.getBoundingClientRect()
    view.clicks.push({
      x: (event.clientX - r.left) * canvas.width / r.width,
      y: (event.clientY - r.top) * canvas.height / r.height
    })
    if (view.clicks.length === 4) {
      view.a4Pixels = Math.max(...view.clicks.flatMap((a, i) =>
        view.clicks.slice(i + 1).map(b => Math.hypot(a.x - b.x, a.y - b.y))
      ))
      canvas.removeEventListener('click', click)
      refreshSlot(type); updateScanActions()
    }
  }
  canvas.addEventListener('click', click)
}

function updateScanActions() {
  const required = ['front', 'right', 'back'].map(k => state.views.get(k))
  const ready = required.every(v => v?.analysis && v.a4Pixels)
  const button = document.querySelector('#build-profile')
  if (button) button.disabled = !ready
  const progress = document.querySelector('#scan-progress')
  if (progress) progress.textContent = fill(text('已完成 {0} / 3–6 个视图', '{0} / 3–6 views ready'), [...state.views.values()].filter(v => v.analysis).length)
  const cancel = document.querySelector('#cancel-analysis')
  if (cancel) cancel.hidden = state.jobs.size === 0
}

function renderMeasurements(profile) {
  const host = document.querySelector('#measurement-editor')
  const labels = {
    chest: text('胸围', 'Bust'), underbust: text('下胸围', 'Underbust'), waist: text('腰围', 'Waist'),
    hips: text('臀围', 'Hips', 'Hip'), highHip: text('高臀围', 'High hip'), neck: text('颈围', 'Neck', 'Neck girth'),
    shoulderToShoulder: text('肩宽', 'Shoulder width'), hpsToWaistBack: text('后腰节长', 'Back waist length'),
    waistToHips: text('腰臀深', 'Waist to hip'), waistToFloor: text('腰至地面', 'Waist to floor'),
    shoulderToWrist: text('袖长', 'Sleeve length'), upperLeg: text('大腿围', 'Upper leg', 'Thigh girth'),
    knee: text('膝围', 'Knee', 'Knee girth'), calf: text('小腿围', 'Calf', 'Calf girth'), crossSeam: text('裆长', 'Crotch length')
  }
  host.innerHTML = Object.entries(labels).map(([key, label]) => {
    const m = profile.measurements[key]
    const low = m.confidence < .6
    return `<label class="measure-row ${low ? 'low' : ''}">
      <span>${esc(label)}<small>${Math.round(m.confidence * 100)}% · ${m.rangeCm.join('–')} cm · ${esc(sourceName(m.source))}</small></span>
      <input type="number" step="0.1" min="1" max="300" data-measure="${key}" value="${m.valueCm}">
      <input type="checkbox" data-confirm="${key}" aria-label="${esc(text('确认', 'Confirm'))} ${esc(label)}">
    </label>`
  }).join('')
  host.querySelectorAll('[data-measure]').forEach(input => input.oninput = () => {
    const m = profile.measurements[input.dataset.measure]
    if (input.validity.valid && input.valueAsNumber > 0) {
      m.valueCm = input.valueAsNumber
      m.valueMm = Math.round(input.valueAsNumber * 10)
      m.source = 'user'
      input.closest('.measure-row').querySelector('small').textContent = `100% · ${sourceName('user')}`
    }
    document.querySelector(`[data-confirm="${input.dataset.measure}"]`).checked = false
    m.confirmed = false; updatePatternButton()
  })
  host.querySelectorAll('[data-confirm]').forEach(input => input.onchange = () => {
    profile.measurements[input.dataset.confirm].confirmed = input.checked
    updatePatternButton()
  })
}

function renderAdvice(profile) {
  const c = core.classifyProfile(profile)
  state.classification = c
  const adviceFor = code => { const data = adviceData[code] || adviceData.straight; return data.en.map((en, i) => text(data.zh[i], en)) }
  const advice = adviceFor(c.code)
  const atlas = runtime().D || []
  const profileName = atlas[c.index]?.[0] || c.code
  document.querySelector('#body-classification').innerHTML =
    `<small>${text('可解释分类', 'Explainable classification')}</small><h3>${esc(profileName)}</h3>
     <p>${text('依据：胸、腰、臀比例与身高。可在下方手动覆盖。', 'Based on chest, waist, hip ratios and height. You can override it.')}</p>
     <ul>${advice.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
     <label>${text('身形覆盖', 'Profile override')}<select id="profile-override">${atlas.map((a, i) => `<option value="${i}" ${i === c.index ? 'selected' : ''}>${esc(a[0])}</option>`).join('')}</select></label>`
  document.querySelector('#profile-override').onchange = event => {
    const selected = Number(event.target.value)
    const codes = ['petite', 'pear', 'apple', 'hourglass', 'straight', 'broad-shoulder', 'tall', 'full-curves']
    const next = adviceData[codes[selected]] ? adviceFor(codes[selected]) : advice
    state.classification = { index: selected, code: codes[selected] || c.code, reason: 'manual-override' }
    document.querySelector('#body-classification h3').textContent = atlas[selected]?.[0] || codes[selected]
    document.querySelector('#body-classification ul').innerHTML = next.map(item => `<li>${esc(item)}</li>`).join('')
  }
}

function clearAvatar() {
  cancelAnimationFrame(state.animation)
  if (state.renderer) {
    state.renderer.dispose()
    state.renderer.domElement.remove()
  }
  state.renderer = state.scene = null
}

function renderAvatar(profile) {
  clearAvatar()
  const host = document.querySelector('#avatar-view')
  const width = Math.max(280, host.clientWidth || 420), height = 440
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(width, height)
  host.replaceChildren(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, width / height, .1, 1000)
  camera.position.set(0, 10, 260)
  scene.add(new THREE.HemisphereLight(0xfff8ee, 0x5a3540, 2.6))
  const material = new THREE.MeshStandardMaterial({ color: 0xc79a86, roughness: .82, metalness: 0, side: THREE.DoubleSide })
  const avatarGroup = new THREE.Group()
  scene.add(avatarGroup)
  const rings = core.meshRings(profile), segments = 36, vertices = [], indices = []
  for (const ring of rings) {
    const y = (ring.y - .45) * profile.heightCm
    for (let i = 0; i < segments; i++) {
      const a = i / segments * Math.PI * 2
      vertices.push(Math.cos(a) * ring.rx, y, Math.sin(a) * ring.rz)
    }
  }
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < segments; i++) {
    const n = (i + 1) % segments, a = r * segments + i, b = r * segments + n
    const c = (r + 1) * segments + i, d = (r + 1) * segments + n
    indices.push(a, c, b, b, c, d)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices); geometry.computeVertexNormals()
  const body = new THREE.Mesh(geometry, material); avatarGroup.add(body)
  const head = new THREE.Mesh(new THREE.SphereGeometry(profile.heightCm * .055, 24, 16), material)
  head.scale.z = .85; head.position.y = profile.heightCm * .49; avatarGroup.add(head)
  const limb = (radius, length, x, y, angle = 0) => {
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 8, 16), material)
    mesh.position.set(x, y, 0); mesh.rotation.z = angle; avatarGroup.add(mesh)
  }
  limb(profile.heightCm * .021, profile.heightCm * .29, -profile.heightCm * .13, profile.heightCm * .2, -.15)
  limb(profile.heightCm * .021, profile.heightCm * .29, profile.heightCm * .13, profile.heightCm * .2, .15)
  limb(profile.heightCm * .033, profile.heightCm * .35, -profile.heightCm * .055, -profile.heightCm * .25)
  limb(profile.heightCm * .033, profile.heightCm * .35, profile.heightCm * .055, -profile.heightCm * .25)
  for (const ring of rings.filter(r => ['chest', 'waist', 'hips'].includes(r.name))) {
    const points = Array.from({ length: segments }, (_, i) => {
      const a = i / segments * Math.PI * 2
      return new THREE.Vector3(Math.cos(a) * ring.rx * 1.015, (ring.y - .45) * profile.heightCm, Math.sin(a) * ring.rz * 1.015)
    })
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: 0x64172c })
    )
    avatarGroup.add(line)
  }
  const grid = new THREE.GridHelper(170, 10, 0xd7c5b4, 0xe9dfd4); grid.position.y = -profile.heightCm * .47; scene.add(grid)
  let dragging = false, last = 0
  renderer.domElement.onpointerdown = e => { dragging = true; last = e.clientX; renderer.domElement.setPointerCapture(e.pointerId) }
  renderer.domElement.onpointermove = e => { if (dragging) { avatarGroup.rotation.y += (e.clientX - last) * .01; last = e.clientX } }
  renderer.domElement.onpointerup = renderer.domElement.onpointercancel = () => { dragging = false }
  const animate = () => {
    state.animation = requestAnimationFrame(animate)
    if (!dragging) avatarGroup.rotation.y += .002
    renderer.render(scene, camera)
  }
  state.renderer = renderer; state.scene = scene; state.avatarGroup = avatarGroup; state.avatarMaterial = material
  document.querySelectorAll('[data-avatar-view]').forEach(button => {
    button.onclick = () => { avatarGroup.rotation.y = +button.dataset.avatarView }
  })
  const wire = document.querySelector('#avatar-wire')
  if (wire) wire.onchange = () => { material.wireframe = wire.checked }
  animate()
}

function updatePatternButton() {
  const required = ['chest', 'waist', 'hips', 'shoulderToShoulder', 'hpsToWaistBack', 'crossSeam']
  const ok = state.profile && required.every(k => state.profile.measurements[k]?.confirmed)
  const btn = document.querySelector('#generate-pattern')
  if (btn) btn.disabled = !ok
  const hint = document.querySelector('#pattern-confirm-hint')
  if (hint) hint.hidden = ok
}

const mm = (profile, key, fallback) => Math.round((profile.measurements[key]?.valueCm || fallback) * 10)

function freeSewingSettings(profile, kind, garmentLength) {
  const m = profile.measurements
  const common = { units: 'metric', paperless: true, sa: 10 }
  if (kind === 'circle' || kind === 'semicircle') return [Sandy, {
    ...common, measurements: { waist: mm(profile, 'waist', 70), hips: mm(profile, 'hips', 96), waistToFloor: mm(profile, 'waistToFloor', 100), waistToHips: mm(profile, 'waistToHips', 20) },
    options: { lengthBonus: garmentLength * 10 - mm(profile, 'waistToFloor', 100), circleRatio: kind === 'semicircle' ? 50 : 100 }
  }]
  if (kind === 'pencil') return [Penelope, {
    ...common, measurements: { waist: mm(profile, 'waist', 70), seat: mm(profile, 'hips', 96), waistToHips: mm(profile, 'waistToHips', 20), waistToSeat: mm(profile, 'waistToSeat', 18), waistToKnee: mm(profile, 'waistToKnee', 60) }
  }]
  if (kind === 'bodice') return [Bella, {
    ...common, measurements: {
      highBust: mm(profile, 'highBust', 86), chest: mm(profile, 'chest', 92), underbust: mm(profile, 'underbust', 78),
      waist: mm(profile, 'waist', 72), waistBack: mm(profile, 'waistBack', 36), bustSpan: mm(profile, 'bustSpan', 19),
      neck: mm(profile, 'neck', 36), hpsToBust: mm(profile, 'hpsToBust', 27), hpsToWaistFront: mm(profile, 'hpsToWaistFront', 43),
      hpsToWaistBack: mm(profile, 'hpsToWaistBack', 41), shoulderToShoulder: mm(profile, 'shoulderToShoulder', 40),
      shoulderSlope: m.shoulderSlope?.valueCm || 13, biceps: mm(profile, 'biceps', 30), shoulderToWrist: mm(profile, 'shoulderToWrist', 58),
      waistToArmpit: mm(profile, 'waistToArmpit', 20), wrist: mm(profile, 'wrist', 16)
    }
  }]
  if (kind === 'trousers') return [Titan, {
    ...common, measurements: {
      crossSeam: mm(profile, 'crossSeam', 68), crossSeamFront: mm(profile, 'crossSeamFront', 32),
      knee: mm(profile, 'knee', 40), seat: mm(profile, 'hips', 96), seatBack: mm(profile, 'seatBack', 50),
      waist: mm(profile, 'waist', 72), waistBack: mm(profile, 'waistBack', 36), waistToFloor: mm(profile, 'waistToFloor', 100),
      waistToKnee: mm(profile, 'waistToKnee', 58), waistToHips: mm(profile, 'waistToHips', 20),
      waistToSeat: mm(profile, 'waistToSeat', 18), waistToUpperLeg: mm(profile, 'waistToUpperLeg', 28)
    }
  }]
  return null
}

function customPatternSvg(profile, kind, length, ease, seamAllowance) {
  const chest = profile.measurements.chest.valueCm, waist = profile.measurements.waist.valueCm
  const hips = profile.measurements.hips.valueCm, shoulder = profile.measurements.shoulderToShoulder.valueCm
  const sa = seamAllowance, pieces = []
  const piece = (x, y, w, h, label, path) => pieces.push({ x, y, w, h, label, path })
  if (kind === 'aline') {
    const top = waist / 4 + ease / 4, bottom = Math.max(hips / 4 + ease / 4, top + length * .18)
    piece(4, 4, bottom, length, text('前片', 'Front'), `M0 0H${top}L${bottom} ${length}H0Z`)
    piece(bottom + 10, 4, bottom, length, text('后片', 'Back'), `M0 0H${top}L${bottom} ${length}H0Z`)
  } else if (kind === 'dress') {
    const bw = chest / 4 + ease / 4, sw = hips / 4 + ease / 4
    piece(4, 4, Math.max(bw, sw), length, text('连衣裙前片', 'Dress front'), `M${bw * .18} 0Q${bw * .5} 5 ${bw} 0L${sw} ${length}H0L0 ${length * .25}Z`)
    piece(sw + 10, 4, Math.max(bw, sw), length, text('连衣裙后片', 'Dress back'), `M${bw * .12} 0Q${bw * .5} 2 ${bw} 0L${sw} ${length}H0L0 ${length * .22}Z`)
  } else {
    const bw = chest / 4 + ease / 4, coat = kind === 'coat', h = length
    piece(4, 4, bw, h, coat ? text('外套前片', 'Coat front') : text('夹克前片', 'Jacket front'), `M${bw * .2} 0Q${bw * .55} 5 ${bw} 3L${bw} ${h}H0L0 ${h * .28}Z`)
    piece(bw + 10, 4, bw, h, coat ? text('外套后片', 'Coat back') : text('夹克后片', 'Jacket back'), `M${bw * .12} 0H${bw}L${bw} ${h}H0Z`)
    const sleeve = profile.measurements.shoulderToWrist.valueCm
    piece(bw * 2 + 16, 4, shoulder * .42, sleeve, text('袖片', 'Sleeve'), `M0 8Q${shoulder * .21} 0 ${shoulder * .42} 8L${shoulder * .34} ${sleeve}H${shoulder * .08}Z`)
  }
  const W = Math.max(...pieces.map(p => p.x + p.w)) + 6, H = Math.max(...pieces.map(p => p.y + p.h)) + 12
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}cm" height="${H}cm" viewBox="0 0 ${W} ${H}">
    <style>path{fill:#fbf3e7;stroke:#651c30;stroke-width:.12}text{font:2px sans-serif;fill:#551627}.guide{stroke:#a8917d;stroke-dasharray:.8 .6;fill:none}</style>
    ${pieces.map(p => `<g transform="translate(${p.x} ${p.y})"><path d="${p.path}"/><path class="guide" d="${p.path}" transform="translate(${sa} ${sa})"/><text x="2" y="${Math.min(p.h - 2, 8)}">${esc(p.label)} · SA ${sa} cm</text><path class="guide" d="M${p.w / 2} 5V${p.h - 5}"/></g>`).join('')}
    <rect x="4" y="${H - 7}" width="5" height="5" fill="none" stroke="#651c30" stroke-width=".1"/><text x="11" y="${H - 3}">5 cm · HAUTE COUTURE · BETA</text>
  </svg>`
}

function openTiledPrint(svg, paper = 'a4') {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = doc.documentElement
  const vb = (root.getAttribute('viewBox') || '0 0 100 100').split(/\s+/).map(Number)
  const rawWidth = root.getAttribute('width') || `${vb[2]}mm`
  const numericWidth = parseFloat(rawWidth) || vb[2]
  const widthCm = /cm$/i.test(rawWidth) ? numericWidth : /in$/i.test(rawWidth) ? numericWidth * 2.54 : numericWidth / 10
  const unitsPerCm = vb[2] / Math.max(.1, widthCm)
  const page = paper === 'letter' ? { w: 19.6, h: 25.9, css: 'letter' } : { w: 19, h: 27.7, css: 'A4' }
  const tileW = page.w * unitsPerCm, tileH = page.h * unitsPerCm
  const cols = Math.ceil(vb[2] / tileW), rows = Math.ceil(vb[3] / tileH)
  const serializer = new XMLSerializer(), pages = []
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const clone = root.cloneNode(true)
    clone.setAttribute('viewBox', `${vb[0] + col * tileW} ${vb[1] + row * tileH} ${tileW} ${tileH}`)
    clone.setAttribute('width', `${page.w}cm`); clone.setAttribute('height', `${page.h}cm`)
    pages.push(`<section class="page">${serializer.serializeToString(clone)}<small>${row + 1}.${col + 1} / ${rows}.${cols}</small></section>`)
  }
  const win = window.open('', '_blank')
  if (!win) return
  win.opener = null
  win.document.write(`<!doctype html><meta charset="utf-8"><title>Haute Couture · Print</title>
    <style>@page{size:${page.css};margin:10mm}*{box-sizing:border-box}body{margin:0;background:#ddd}.page{position:relative;width:${page.w}cm;height:${page.h}cm;margin:8mm auto;background:white;break-after:page;overflow:hidden}.page svg{display:block}.page small{position:absolute;right:2mm;bottom:1mm;font:8pt sans-serif}@media print{body{background:white}.page{margin:0}}</style>
    ${pages.join('')}`)
  win.document.close()
  setTimeout(() => win.print(), 250)
}

async function generatePattern() {
  const kind = document.querySelector('#pattern-kind').value
  const length = +document.querySelector('#garment-length').value
  const ease = +document.querySelector('#design-ease').value
  const sa = +document.querySelector('#seam-allowance').value
  const fabricWidth = +document.querySelector('#fabric-width').value
  const host = document.querySelector('#pattern-output')
  host.innerHTML = `<p>${text('正在生成纸样…', 'Generating pattern…')}</p>`
  try {
    let svg
    const fsSettings = freeSewingSettings(state.profile, kind, length)
    if (fsSettings) {
      const [Design, settings] = fsSettings
      settings.sa = sa * 10
      svg = new Design(settings).draft().render()
    } else svg = customPatternSvg(state.profile, kind, length, ease, sa)
    if (state.patternUrl) URL.revokeObjectURL(state.patternUrl)
    state.patternSvg = svg
    state.patternUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    const svgDoc = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    const rawPatternWidth = svgDoc.getAttribute('width') || ''
    const numericPatternWidth = parseFloat(rawPatternWidth)
    const patternWidthCm = /cm$/i.test(rawPatternWidth) ? numericPatternWidth : /in$/i.test(rawPatternWidth) ? numericPatternWidth * 2.54 : numericPatternWidth / 10
    const exceedsFabric = Number.isFinite(patternWidthCm) && patternWidthCm > fabricWidth
    const widthMessage = exceedsFabric
      ? fill(text('纸样总宽约 {0} cm，超过 {1} cm 面料幅宽；需旋转或分层排料。', 'The pattern is about {0} cm wide, more than the {1} cm fabric width; turn or nest the pieces.'), patternWidthCm.toFixed(0), fabricWidth)
      : fill(text('纸样总宽与 {0} cm 面料幅宽初检通过，裁剪前仍需正式排料。', 'A first check against the {0} cm fabric width passed; lay the pieces out properly before cutting.'), fabricWidth)
    host.innerHTML = `<div class="pattern-preview">${svg}</div>
      <div class="pattern-warning"><b>${text('生成检查', 'Generation checks')}</b><ul>
        <li>${fill(text('缝份 {0} cm 已写入生成参数。', 'A seam allowance of {0} cm is included.'), sa.toFixed(1))}</li>
        <li>${exceedsFabric ? '⚠ ' : '✓ '}${widthMessage}</li>
        <li>${text('请按 100% 打印并核对 5 cm 方框；裁剪正料前先制作坯布样衣。', 'Print at 100% and verify the 5 cm square; make a toile before cutting final cloth.')}</li>
      </ul></div>
      <a class="cta" download="haute-couture-${kind}.svg" href="${state.patternUrl}">${text('下载 1:1 SVG', 'Download 1:1 SVG')} ↓</a>
      <select id="print-paper" aria-label="${text('纸张', 'Paper')}"><option value="a4">A4</option><option value="letter">Letter</option></select>
      <button type="button" id="print-tiled">${text('分页打印', 'Tiled print')}</button>
      <button type="button" id="download-json">${text('下载量体 JSON', 'Download measurements JSON')}</button>`
    document.querySelector('#print-tiled').onclick = () => openTiledPrint(state.patternSvg, document.querySelector('#print-paper').value)
    document.querySelector('#download-json').onclick = () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(state.profile, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a'); a.href = url; a.download = 'haute-couture-measurements.json'; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  } catch (error) {
    host.innerHTML = `<p class="scan-error">${text('纸样生成失败，请确认所有关键尺寸。', 'Pattern generation failed. Confirm all critical measurements.')} ${esc(error.message)}</p>`
  }
}

function buildProfile() {
  const height = +document.querySelector('#scan-height').value
  try {
    const views = [...state.views.values()].filter(v => v.analysis)
    state.profile = core.estimateMeasurements(views, height)
    renderMeasurements(state.profile); renderAdvice(state.profile); renderAvatar(state.profile)
    document.querySelector('#results-step').hidden = false
    document.querySelector('#pattern-step').hidden = false
    document.querySelector('#results-step').scrollIntoView({ behavior: 'smooth', block: 'start' })
    updatePatternButton()
  } catch (error) {
    document.querySelector('#scan-main-status').textContent = text('至少需要通过标定的正面、右侧和背面照片。', 'Calibrated front, right-side and back photos are required.')
  }
}

function mount() {
  const host = document.querySelector('#scan-app')
  if (!host || state.mounted || !core) return
  state.mounted = true
  host.innerHTML = `
    <section class="scan-hero">
      <div><small>BETA · LOCAL MULTI-VIEW</small><h2>${text('本地多视图量体', 'Local multi-view fitting')}</h2>
      <p>${text('照片只在此浏览器内分析。结果是估算值，必须确认尺寸并先做坯布样衣。', 'Photos are analysed only in this browser. Results are estimates: confirm measurements and make a toile.')}</p></div>
      <div class="privacy-badge">◉ ${text('不上传 · 不保存 · 不识别身份', 'No upload · No storage · No identity')}</div>
    </section>
    <nav class="scan-steps" aria-label="${text('量体步骤', 'Fitting steps')}">
      ${[text('准备', 'Setup'), text('照片', 'Photos'), text('标定', 'Calibration'), '3D', text('建议', 'Advice'), text('纸样', 'Pattern')].map((s, i) => `<span>${String(i + 1).padStart(2, '0')} ${s}</span>`).join('')}
    </nav>
    <section class="scan-card">
      <h3>01 · ${text('准备与尺度', 'Setup and scale')}</h3>
      <div class="scan-setup">
        <label>${text('真实身高', 'Measured height')} (cm)<input id="scan-height" type="number" min="120" max="220" step=".1" value="165" required></label>
        <label class="scan-consent"><input id="scan-consent" type="checkbox"> ${text('我同意在本设备内处理照片，并理解尺寸为估算值。', 'I consent to on-device processing and understand measurements are estimates.')}</label>
      </div>
      <details><summary>${text('拍摄要求', 'Capture requirements')}</summary><p>${text('贴身哑光衣物、自然 A 字站姿、头脚完整、相机高度和距离不变；A4 纸需与身体处于同一深度平面。', 'Wear close-fitting matte clothing, use a neutral A-pose, keep head and feet visible, and keep camera height/distance fixed. Place A4 paper at the same depth as the body.')}</p></details>
    </section>
    <section class="scan-card">
      <div class="scan-section-head"><div><h3>02–03 · ${text('3–6 张照片与 A4 标定', '3–6 photos and A4 calibration')}</h3><p id="scan-progress"></p></div><p id="scan-main-status" role="status"></p></div>
      <div class="view-grid">${viewDefs().map(([type, name, required]) => `
        <article class="view-card" data-view="${type}">
          <div class="view-card-head"><b>${esc(name)}${required ? ' *' : ''}</b><button type="button" class="remove-view" hidden aria-label="${text('删除', 'Remove')}">×</button></div>
          <canvas width="1" height="1" aria-label="${esc(name)}"></canvas>
          <label class="view-upload"><input type="file" accept="image/jpeg,image/png,image/webp" hidden>${text('选择照片', 'Choose photo')} ↑</label>
          <button type="button" class="calibrate" hidden>${text('手工标定 A4', 'Mark the A4 sheet')}</button>
          <small class="scan-status">${text('等待照片', 'Waiting for a photo')}</small>
        </article>`).join('')}</div>
      <button type="button" id="cancel-analysis" hidden>${text('取消分析', 'Cancel analysis')}</button>
      <button type="button" class="cta" id="build-profile" disabled>${text('生成尺寸与 3D', 'Build measurements and 3D')} →</button>
    </section>
    <section class="scan-card" id="results-step" hidden>
      <h3>04–05 · ${text('近似 3D、尺寸与建议', 'Approximate 3D, measurements and advice')}</h3>
      <div class="scan-results"><div><div class="avatar-toolbar"><button type="button" data-avatar-view="0">${text('正面', 'Front', 'Front view')}</button><button type="button" data-avatar-view="${Math.PI / 2}">${text('侧面', 'Side', 'Side view')}</button><button type="button" data-avatar-view="${Math.PI}">${text('背面', 'Back', 'Back view')}</button><label><input id="avatar-wire" type="checkbox"> ${text('线框', 'Wireframe')}</label></div><div id="avatar-view" class="avatar-view" aria-label="${text('近似 3D 人体', 'Approximate 3D body')}"></div></div>
      <div><div id="body-classification" class="advice-panel"></div><div id="measurement-editor" class="measurement-editor"></div>
      <button type="button" id="confirm-key">${text('确认关键尺寸', 'Confirm critical measurements')}</button>
      <button type="button" id="open-drape">${text('在 3D 试衣中试穿', 'Try garments on in 3D')} →</button></div></div>
    </section>
    <section class="scan-card" id="pattern-step" hidden>
      <h3>06 · ${text('基础纸样生成', 'Base pattern generation')}</h3>
      <div class="pattern-controls">
        <label>${text('款式', 'Style')}<select id="pattern-kind">
          <option value="circle">${text('全圆裙', 'Full-circle skirt')}</option><option value="semicircle">${text('半圆裙', 'Half-circle skirt')}</option><option value="pencil">${text('铅笔裙', 'Pencil skirt')}</option>
          <option value="aline">${text('A 字裙', 'A-line skirt')}</option><option value="bodice">${text('基础上衣原型', 'Basic bodice')}</option>
          <option value="dress">${text('基础连衣裙', 'Basic dress')}</option><option value="trousers">${text('直筒裤原型', 'Trouser block')}</option>
          <option value="jacket">${text('无里夹克', 'Unlined jacket')}</option><option value="coat">${text('基础外套', 'Basic coat')}</option>
        </select></label>
        <label>${text('衣长', 'Length', 'Garment length')} (cm)<input id="garment-length" type="number" min="25" max="150" value="65"></label>
        <label>${text('设计松量', 'Design ease')} (cm)<input id="design-ease" type="number" min="0" max="35" value="6"></label>
        <label>${text('缝份', 'Seam allowance')} (cm)<input id="seam-allowance" type="number" min="0" max="3" step=".1" value="1"></label>
        <label>${text('面料幅宽', 'Fabric width')} (cm)<input id="fabric-width" type="number" min="70" max="220" step="1" value="145"></label>
      </div>
      <p id="pattern-confirm-hint">${text('请先确认胸、腰、臀、肩宽、后腰节长和裆长。', 'Confirm chest, waist, hips, shoulder width, back-waist and crotch length first.')}</p>
      <button type="button" class="cta" id="generate-pattern" disabled>${text('生成纸样', 'Generate pattern')} →</button>
      <div id="pattern-output" aria-live="polite"></div>
    </section>`
  for (const [type] of viewDefs()) {
    const card = host.querySelector(`[data-view="${type}"]`)
    const input = card.querySelector('input[type=file]')
    input.onchange = () => {
      if (!host.querySelector('#scan-consent').checked) {
        input.value = ''; host.querySelector('#scan-main-status').textContent = text('请先勾选本地处理同意。', 'Consent to local processing first.'); return
      }
      if (input.files[0]) loadView(type, input.files[0]).catch(() => refreshSlot(type))
    }
    card.querySelector('.remove-view').onclick = () => removeView(type)
    card.querySelector('.calibrate').onclick = () => startCalibration(type)
  }
  host.querySelector('#build-profile').onclick = buildProfile
  host.querySelector('#cancel-analysis').onclick = () => cancelAnalysis()
  host.querySelector('#confirm-key').onclick = () => {
    for (const key of ['chest', 'waist', 'hips', 'shoulderToShoulder', 'hpsToWaistBack', 'crossSeam']) {
      const input = host.querySelector(`[data-confirm="${key}"]`)
      if (input) { input.checked = true; state.profile.measurements[key].confirmed = true }
    }
    updatePatternButton()
  }
  host.querySelector('#generate-pattern').onclick = generatePattern
  updateScanActions()
}

// Switches between the photo workbench and the 3D fitting room. The 3D room
// is only built the first time it is shown, so its canvas has a real size.
let drape = null, drapeReady = null
async function showTool(tool, useProfile) {
  const scanHost = document.querySelector('#scan-app'), drapeHost = document.querySelector('#drape-app')
  if (!scanHost || !drapeHost) return
  const three = tool === '3d'
  scanHost.hidden = three; drapeHost.hidden = !three
  document.querySelectorAll('[data-tool]').forEach(tab => {
    const on = (tab.dataset.tool === '3d') === three
    tab.classList.toggle('on', on); tab.setAttribute('aria-selected', on)
  })
  // The 3D room fills the screen, so the page heading steps back while it is open.
  document.body.classList.toggle('tool-3d', three)
  const heading = document.querySelector('main > h1'), tab = document.querySelector('[data-tool="3d"]')
  if (heading && tab) { heading.dataset.title ||= heading.textContent; heading.textContent = three ? tab.textContent : heading.dataset.title }
  if (!three) return
  // The 3D room is built the first time it is shown.
  drapeReady ||= mountDrape(drapeHost, { state })
  drape = await drapeReady
  drape?.offerScan()
  if (useProfile) drape?.useScan()
}
// The page around the tools is written by studio.js before the words of the
// current language have arrived; its heading, introduction and tabs follow here.
function localizePage() {
  const set = (selector, value) => { const el = document.querySelector(selector); if (el) el.textContent = value }
  set('main > h1', text('本地多视图量体与纸样', 'Local multi-view fitting & patterns'))
  set('main > h1 + p', text('使用 3–6 张照片、实测身高和 A4 标定生成近似 3D、估算尺寸、设计建议和基础纸样。照片不离开浏览器。', 'Use 3–6 photos, measured height and A4 calibration to build an approximate 3D body, estimated measurements, design advice and base patterns. Photos never leave this browser.'))
  set('[data-tool="scan"]', text('照片量体与纸样', 'Photo measuring & patterns'))
  set('[data-tool="3d"]', text('3D 虚拟试衣', '3D virtual fitting'))
  document.querySelector('.tool-switch')?.setAttribute('aria-label', text('工具', 'Tools'))
}
async function mountTools() {
  // The bundle is shared by every page: the colour page has its 3D figures,
  // and only the studio page carries the tools.
  const colors = document.querySelector('#color-stage')
  if (colors) mountColorStage(colors)
  if (!document.querySelector('#scan-app')) return
  await loadWords()
  localizePage()
  mount()
  document.querySelectorAll('[data-tool]').forEach(tab => {
    tab.onclick = () => {
      showTool(tab.dataset.tool)
      // Bring the 3D stage into view: the cloth only falls while it is on screen.
      if (tab.dataset.tool === '3d') tab.parentElement.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  })
  const open = document.querySelector('#open-drape')
  if (open) open.onclick = () => { showTool('3d', true); document.querySelector('.tool-switch')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  if (new URLSearchParams(location.search).get('tool') === '3d') showTool('3d')
}

globalThis.ScanWorkbench = { mount: () => loadWords().then(mount), state, showTool, get drape() { return drape } }
addEventListener('beforeunload', () => {
  cancelAnalysis()
  clearAvatar()
  drape?.dispose()
  state.pose?.close?.()
  if (state.patternUrl) URL.revokeObjectURL(state.patternUrl)
})
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountTools)
else mountTools()
