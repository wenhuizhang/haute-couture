// 3D virtual fitting room: an adjustable avatar, a garment cut from the flat
// pattern, live cloth simulation, fabric presets, strain and fit maps,
// colourways, a linked 2D pattern view, snapshots and OBJ export.
// The physics lives in src/client/drape-core.js; this file is the interface.
import * as THREE from 'three'

const core = globalThis.DrapeCore
const runtime = () => globalThis.FormStyleRuntime || {}
const isZh = () => (runtime().lang || document.documentElement.lang).startsWith('zh')
const text = (zh, en) => isZh() ? zh : en
const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// Starting measurements for the eight silhouettes of the atlas (cm).
const PRESETS = [
  { height: 155, chest: 82, underbust: 71, waist: 66, hips: 88, shoulder: 36 },
  { height: 163, chest: 84, underbust: 73, waist: 68, hips: 102, shoulder: 37 },
  { height: 162, chest: 100, underbust: 90, waist: 94, hips: 102, shoulder: 40 },
  { height: 166, chest: 94, underbust: 78, waist: 66, hips: 96, shoulder: 39 },
  { height: 168, chest: 86, underbust: 76, waist: 74, hips: 90, shoulder: 39 },
  { height: 170, chest: 94, underbust: 80, waist: 72, hips: 90, shoulder: 43 },
  { height: 178, chest: 86, underbust: 75, waist: 68, hips: 92, shoulder: 40 },
  { height: 165, chest: 110, underbust: 96, waist: 92, hips: 116, shoulder: 42 }
]
const BODY_FIELDS = [
  ['height', '身高', 'Height'], ['chest', '胸围', 'Bust'], ['underbust', '下胸围', 'Underbust'],
  ['waist', '腰围', 'Waist'], ['hips', '臀围', 'Hips'], ['shoulder', '肩宽', 'Shoulder width']
]
const PIECES = {
  'skirt-panel': ['裙片', 'Skirt panel'], 'skirt-front': ['前裙片', 'Skirt front'], 'skirt-back': ['后裙片', 'Skirt back'],
  front: ['前片', 'Front'], back: ['后片', 'Back'], sleeve: ['袖片', 'Sleeve'],
  'trouser-front': ['前裤片', 'Trouser front'], 'trouser-back': ['后裤片', 'Trouser back']
}
const VERDICTS = {
  'too-tight': ['过紧，超出面料弹性', 'Too tight for this fabric'], stretched: ['需拉伸', 'Needs stretch'],
  close: ['贴体', 'Close'], fitted: ['合体', 'Fitted'], relaxed: ['宽松', 'Relaxed'], loose: ['很宽松', 'Loose']
}
const LEVELS = { chest: ['胸围', 'Bust'], waist: ['腰围', 'Waist'], hips: ['臀围', 'Hips'] }
const PALETTE = ['64172c', 'a85c65', 'd8b0a6', 'f2e6d8', '2a2020', '111827', '26354a', '667085', '736d63', 'd8d0c3', '7f9b86', '173f35', '204b7a', '5b2b66', 'b58b2a', 'faf8f3']

// Strain 0 … 10 % and cloth-to-body gap 0 … 6 cm, as colour ramps.
const STRAIN_RAMP = [[0, [0.23, 0.36, 0.55]], [.25, [0.25, 0.61, 0.42]], [.55, [0.91, 0.77, 0.28]], [1, [0.75, 0.22, 0.17]]]
const GAP_RAMP = [[0, [0.72, 0.2, 0.22]], [.2, [0.91, 0.72, 0.3]], [.5, [0.35, 0.62, 0.5]], [1, [0.26, 0.38, 0.58]]]
function ramp(stops, t, out, k) {
  t = Math.max(0, Math.min(1, t))
  let i = 0; while (i < stops.length - 2 && t > stops[i + 1][0]) i++
  const [t0, a] = stops[i], [t1, b] = stops[i + 1], f = (t - t0) / (t1 - t0)
  out[k] = a[0] + (b[0] - a[0]) * f; out[k + 1] = a[1] + (b[1] - a[1]) * f; out[k + 2] = a[2] + (b[2] - a[2]) * f
}
const css = stops => 'linear-gradient(90deg,' + stops.map(([t, c]) => `rgb(${c.map(v => Math.round(v * 255)).join(',')}) ${t * 100}%`).join(',') + ')'

// A small greyscale weave drawn on a canvas; the garment colour multiplies it.
function weaveTexture(key) {
  const size = 128, canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), ctx = canvas.getContext('2d')
  const image = ctx.createImageData(size, size), data = image.data
  let seed = 7
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 1
    if (key === 'wool') v = .9 + .1 * Math.sin((x + y) * Math.PI / 4) + (noise() - .5) * .06
    else if (key === 'denim') v = .78 + .2 * Math.sin((x + y) * Math.PI / 4) + (noise() - .5) * .14
    else if (key === 'tweed') v = .74 + .12 * Math.sign(Math.sin(x * Math.PI / 8) * Math.sin(y * Math.PI / 8)) + (noise() - .5) * .3
    else if (key === 'linen') v = .86 + .07 * Math.sin(x * Math.PI / 2) * Math.sin(y * Math.PI / 2) + (noise() - .5) * .12
    else if (key === 'velvet') v = .8 + (noise() - .5) * .22
    else if (key === 'organza') v = .9 + .1 * Math.max(Math.sin(x * Math.PI / 4), Math.sin(y * Math.PI / 4))
    else if (key === 'leather') v = .85 + .12 * Math.sin(x * .7 + Math.sin(y * .5) * 2) * Math.sin(y * .6) + (noise() - .5) * .08
    else if (key === 'jersey') v = .88 + .1 * Math.sin(x * Math.PI / 2)
    else v = .95 + .05 * Math.sin(y * Math.PI / 32 + Math.sin(x * .1))
    const c = Math.max(0, Math.min(255, v * 255)), k = (y * size + x) * 4
    data[k] = data[k + 1] = data[k + 2] = c; data[k + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  const tile = { tweed: 5, leather: 9, silk: 24, velvet: 6 }[key] || 3   // cm per repeat
  texture.repeat.set(1 / tile, 1 / tile)
  return texture
}

export function mountDrape(host, scan) {
  if (!host || host.dataset.mounted || !core) return null
  host.dataset.mounted = '1'
  const atlas = runtime().D || []
  const state = {
    spec: Object.assign({}, PRESETS[4]), preset: 4,
    design: { kind: 'dress', size: '', ease: core.GARMENTS.dress.ease, length: core.GARMENTS.dress.length, flare: core.GARMENTS.dress.flare },
    fabricKey: 'wool', fabric: Object.assign({}, core.FABRICS.wool), color: '#64172c', colorways: [],
    mode: 'fabric', avatar: true, running: true, turntable: false, wind: false,
    body: null, cloth: null, sim: null, calm: 0, frame: 0, visible: true, slow: 0
  }

  const fabricName = key => core.FABRICS[key][isZh() ? 'zh' : 'en']
  const garmentName = key => core.GARMENTS[key][isZh() ? 'zh' : 'en']
  const slider = (id, label, min, max, step, value, unit = 'cm') => `<label class="drape-field"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"><output for="${id}">${value}${unit ? ' ' + unit : ''}</output></label>`

  host.innerHTML = `
    <section class="scan-hero">
      <div><small>BETA · 3D VIRTUAL FITTING</small><h2>${text('3D 虚拟试衣', '3D virtual fitting')}</h2>
      <p>${text('调整人台尺寸，选择款式和面料，布料会按物理规律垂落在人台上。应变图显示哪里偏紧；2D 纸样与 3D 同步。', 'Set the avatar measurements, pick a style and a fabric, and the cloth drapes on the avatar under gravity. The strain map shows where it is tight; the 2D pattern follows the 3D garment.')}</p></div>
      <div class="privacy-badge">◉ ${text('全部在浏览器内计算', 'Computed entirely in this browser')}</div>
    </section>
    <div class="drape">
      <div class="drape-bar" role="toolbar" aria-label="${text('3D 工具', '3D tools')}">
        <button type="button" id="drape-play" class="on"></button>
        <button type="button" id="drape-reset">↺ ${text('重新垂落', 'Re-drape')}</button>
        <span class="drape-gap"></span>
        <button type="button" data-drape-view="0">${text('正面', 'Front')}</button>
        <button type="button" data-drape-view="${Math.PI / 2}">${text('侧面', 'Side')}</button>
        <button type="button" data-drape-view="${Math.PI}">${text('背面', 'Back')}</button>
        <button type="button" id="drape-zoom-in" aria-label="${text('放大', 'Zoom in')}">＋</button>
        <button type="button" id="drape-zoom-out" aria-label="${text('缩小', 'Zoom out')}">－</button>
        <span class="drape-gap"></span>
        <button type="button" id="drape-turn">${text('转台', 'Turntable')}</button>
        <button type="button" id="drape-wind">${text('风', 'Wind')}</button>
        <span class="drape-gap"></span>
        <button type="button" id="drape-shot">${text('快照 PNG', 'Snapshot PNG')} ↓</button>
        <button type="button" id="drape-obj">${text('导出 OBJ', 'Export OBJ')} ↓</button>
      </div>
      <div class="drape-main">
        <div class="drape-stage" id="drape-stage">
          <p class="drape-status" id="drape-status" role="status"></p>
          <div class="drape-legend" id="drape-legend" hidden><span></span><i></i><span></span></div>
          <p class="drape-hint">${text('拖动空白处旋转 · 拖动布料可拉扯 · Ctrl + 滚轮缩放', 'Drag the background to orbit · drag the cloth to pull it · Ctrl + wheel to zoom')}</p>
        </div>
        <aside class="drape-panel">
          <div class="drape-tabs" role="tablist">
            ${[['avatar', text('人台', 'Avatar')], ['garment', text('服装', 'Garment')], ['fabric', text('面料', 'Fabric')], ['color', text('配色', 'Colorway')], ['view', text('显示', 'Display')]].map(([id, label], i) => `<button type="button" role="tab" data-drape-tab="${id}" aria-selected="${i === 1}" class="${i === 1 ? 'on' : ''}">${label}</button>`).join('')}
          </div>
          <div class="drape-pane" data-drape-pane="avatar" hidden>
            <label class="drape-field"><span>${text('身形预设', 'Body preset')}</span><select id="drape-preset">
              ${PRESETS.map((_, i) => `<option value="${i}" ${i === 4 ? 'selected' : ''}>${esc(atlas[i]?.[0] || 'Profile ' + (i + 1))}</option>`).join('')}
              <option value="scan" hidden>${text('照片量体结果', 'Photo measurements')}</option>
              <option value="custom" hidden>${text('自定义', 'Custom')}</option>
            </select></label>
            ${BODY_FIELDS.map(([key, zh, en]) => slider('drape-body-' + key, text(zh, en), core.LIMITS[key][0], core.LIMITS[key][1], .5, state.spec[key])).join('')}
            <button type="button" id="drape-use-scan" hidden>${text('使用照片量体结果', 'Use photo measurements')}</button>
          </div>
          <div class="drape-pane" data-drape-pane="garment">
            <label class="drape-field"><span>${text('款式', 'Style')}</span><select id="drape-kind">${Object.keys(core.GARMENTS).map(key => `<option value="${key}" ${key === state.design.kind ? 'selected' : ''}>${garmentName(key)}</option>`).join('')}</select></label>
            <label class="drape-field"><span>${text('尺码', 'Size')}</span><select id="drape-size"><option value="">${text('量身定制', 'Made to measure')}</option>${Object.entries(core.SIZES).map(([size, g]) => `<option value="${size}">${size} · ${g.join(' / ')}</option>`).join('')}</select></label>
            ${slider('drape-ease', text('松量', 'Ease'), -10, 30, .5, state.design.ease)}
            ${slider('drape-length', text('衣长', 'Length'), 30, 140, 1, state.design.length)}
            ${slider('drape-flare', text('摆量', 'Flare'), 0, 100, 5, state.design.flare * 100, '%')}
            <p class="drape-note">${text('量身定制：按人台尺寸加松量裁剪。选成衣尺码则按标准胸 / 腰 / 臀裁剪，再穿到当前人台上。', 'Made to measure cuts the garment from the avatar plus ease. A ready-made size is cut for standard bust / waist / hips and then worn by this avatar.')}</p>
          </div>
          <div class="drape-pane" data-drape-pane="fabric" hidden>
            <div class="drape-chips" id="drape-fabrics">${Object.keys(core.FABRICS).map(key => `<button type="button" data-fabric="${key}" class="${key === state.fabricKey ? 'on' : ''}">${fabricName(key)}</button>`).join('')}</div>
            ${slider('drape-gsm', text('克重', 'Weight'), 30, 700, 10, state.fabric.gsm, 'g/m²')}
            ${slider('drape-bend', text('硬挺度', 'Stiffness'), 0, 100, 1, Math.round(state.fabric.bend * 100), '%')}
            ${slider('drape-stretch', text('弹性', 'Stretch'), 0, 60, .5, state.fabric.stretch, '%')}
            <p class="drape-note">${text('硬挺度决定褶皱大小，克重决定下垂程度，弹性决定偏小的衣服能否穿上。', 'Stiffness sets the size of the folds, weight how much the cloth drops, and stretch whether a small garment can still be worn.')}</p>
          </div>
          <div class="drape-pane" data-drape-pane="color" hidden>
            <label class="drape-field"><span>${text('颜色', 'Color')}</span><input type="color" id="drape-color" value="${state.color}"></label>
            <div class="drape-swatches" id="drape-swatches">${PALETTE.map(c => `<button type="button" data-color="#${c}" style="--color:#${c}" aria-label="#${c}"></button>`).join('')}</div>
            <button type="button" id="drape-save-way">＋ ${text('保存为配色方案', 'Save as colorway')}</button>
            <div class="drape-ways" id="drape-ways" aria-label="${text('配色方案', 'Colorways')}"></div>
          </div>
          <div class="drape-pane" data-drape-pane="view" hidden>
            <div class="drape-modes" id="drape-modes" role="radiogroup" aria-label="${text('显示模式', 'Display mode')}">
              ${[['fabric', text('面料', 'Fabric')], ['strain', text('应变图', 'Strain map')], ['gap', text('贴体图', 'Fit map')], ['mesh', text('网格', 'Mesh')]].map(([id, label]) => `<button type="button" role="radio" data-mode="${id}" aria-checked="${id === 'fabric'}" class="${id === 'fabric' ? 'on' : ''}">${label}</button>`).join('')}
            </div>
            <label class="drape-check"><input type="checkbox" id="drape-avatar" checked> ${text('显示人台', 'Show avatar')}</label>
            <p class="drape-note">${text('应变图：围度方向的布料被拉长了多少。贴体图：布料离身体多远。', 'Strain map: how far the cloth is stretched around the body. Fit map: how far the cloth sits from the body.')}</p>
          </div>
        </aside>
      </div>
      <div class="drape-lower">
        <div class="drape-card"><h4>${text('2D 纸样', '2D pattern')}</h4><canvas id="drape-pattern" width="900" height="420" aria-label="${text('2D 纸样', '2D pattern')}"></canvas><p class="drape-note" id="drape-pattern-note"></p></div>
        <div class="drape-card"><h4>${text('合体度', 'Fit check')}</h4><table class="drape-fit" id="drape-fit"></table><p class="drape-note">${text('松量 = 成衣围度 − 身体围度。示意模拟，裁剪前仍需试做坯布样衣。', 'Ease = garment girth − body girth. An approximation: make a toile before cutting cloth.')}</p></div>
      </div>
    </div>`

  const $ = selector => host.querySelector(selector)
  const stage = $('#drape-stage')

  // ------------------------------------------------------------------ scene
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  stage.prepend(renderer.domElement)
  renderer.domElement.setAttribute('aria-label', text('3D 试衣视图', '3D fitting view'))
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(28, 1, 5, 3000)
  const orbit = { theta: .45, phi: 1.42, radius: 440, target: new THREE.Vector3(0, 86, 0) }
  scene.add(new THREE.HemisphereLight(0xfff6ea, 0x8a7378, 2.1))
  const key = new THREE.DirectionalLight(0xffffff, 2.6)
  key.position.set(110, 260, 190); key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -120, right: 120, top: 210, bottom: -20, near: 50, far: 700 })
  key.shadow.bias = -.0006; key.shadow.normalBias = .9
  scene.add(key)
  const rim = new THREE.DirectionalLight(0xffe2d2, .9); rim.position.set(-160, 140, -200); scene.add(rim)
  const turntable = new THREE.Group(); scene.add(turntable)
  const floor = new THREE.Mesh(new THREE.CircleGeometry(78, 64), new THREE.MeshStandardMaterial({ color: 0xb9ab9b, roughness: 1 }))
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; turntable.add(floor)
  const edge = new THREE.Mesh(new THREE.RingGeometry(77, 78, 64), new THREE.MeshBasicMaterial({ color: 0x68182d }))
  edge.rotation.x = -Math.PI / 2; edge.position.y = .05; turntable.add(edge)
  const skin = new THREE.MeshStandardMaterial({ color: 0xcdb7a4, roughness: .78, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 })
  const clothMaterial = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, roughness: .8 })
  // Armholes are trimmed in the shader along the zero line of the `cut` field,
  // which gives a smooth edge on a coarse mesh.
  clothMaterial.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float cut;\nvarying float vCut;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = cut;')
    shader.fragmentShader = 'varying float vCut;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', 'if (vCut > 0.0) discard;\n#include <clipping_planes_fragment>')
  }
  const textures = {}
  let avatarMesh = null, clothMesh = null, colors = null, dirty = true

  function placeCamera() {
    const s = Math.sin(orbit.phi)
    camera.position.set(orbit.target.x + orbit.radius * s * Math.sin(orbit.theta), orbit.target.y + orbit.radius * Math.cos(orbit.phi), orbit.target.z + orbit.radius * s * Math.cos(orbit.theta))
    camera.lookAt(orbit.target); dirty = true
  }
  function resize() {
    const width = Math.max(260, stage.clientWidth), height = Math.max(380, Math.min(640, Math.round(width * 1.05)))
    renderer.setSize(width, height); camera.aspect = width / height; camera.updateProjectionMatrix(); dirty = true
  }

  function buildAvatar() {
    state.body = core.makeBody(state.spec)
    const parts = core.bodyMeshes(state.body)
    let vertices = 0, triangles = 0
    for (const part of parts) { vertices += part.positions.length; triangles += part.indices.length }
    const positions = new Float32Array(vertices), indices = new Uint32Array(triangles)
    let v = 0, t = 0
    for (const part of parts) {
      positions.set(part.positions, v)
      for (let i = 0; i < part.indices.length; i++) indices[t + i] = part.indices[i] + v / 3
      v += part.positions.length; t += part.indices.length
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(indices, 1)); geometry.computeVertexNormals()
    if (avatarMesh) { turntable.remove(avatarMesh); avatarMesh.geometry.dispose() }
    avatarMesh = new THREE.Mesh(geometry, skin)
    avatarMesh.castShadow = avatarMesh.receiveShadow = true; avatarMesh.visible = state.avatar
    turntable.add(avatarMesh)
    orbit.target.y = state.body.H * .5
    orbit.radius = Math.max(orbit.radius, state.body.H * 2.2)
    placeCamera()
  }

  function fabricNow() { return Object.assign({}, core.FABRICS[state.fabricKey], state.fabric) }

  function buildGarment() {
    const d = state.design, spec = core.GARMENTS[d.kind]
    d.length = Math.max(spec.range[0], Math.min(spec.range[1], d.length))
    const designBody = d.size ? core.makeBody(core.sizedBody(state.spec, d.size)) : state.body
    state.cloth = core.buildGarment(designBody, d)
    state.sim = core.createSim(state.cloth, state.body, fabricNow())
    state.sim.wind = state.wind ? 260 : 0
    const cloth = state.cloth, geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(cloth.pos, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(cloth.uv, 2))
    geometry.setAttribute('cut', new THREE.BufferAttribute(cloth.cut, 1))
    colors = new Float32Array(cloth.n * 3).fill(1)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometry.setIndex(new THREE.BufferAttribute(cloth.tris, 1)); geometry.computeVertexNormals()
    if (clothMesh) { turntable.remove(clothMesh); clothMesh.geometry.dispose() }
    clothMesh = new THREE.Mesh(geometry, clothMaterial)
    clothMesh.castShadow = clothMesh.receiveShadow = true; clothMesh.frustumCulled = false
    turntable.add(clothMesh)
    state.calm = 0; state.frame = 0
    setRunning(true); paintMaterial(); report()
    host.dataset.garment = d.kind; host.dataset.particles = cloth.n
  }

  // Keeps the draped shape and only changes how the cloth behaves from here on.
  function swapFabric() {
    state.sim = core.createSim(state.cloth, state.body, fabricNow())
    state.sim.wind = state.wind ? 260 : 0
    state.calm = 0; state.frame = 0; setRunning(true); paintMaterial(); report()
  }

  function paintMaterial() {
    const f = fabricNow(), mapped = state.mode === 'strain' || state.mode === 'gap'
    if (!textures[state.fabricKey]) textures[state.fabricKey] = weaveTexture(state.fabricKey)
    clothMaterial.map = mapped ? null : textures[state.fabricKey]
    clothMaterial.vertexColors = mapped
    clothMaterial.color.set(mapped ? '#ffffff' : state.color)
    clothMaterial.roughness = mapped ? .9 : f.rough
    clothMaterial.sheen = mapped ? 0 : f.sheen
    clothMaterial.sheenRoughness = .45
    clothMaterial.sheenColor.set(state.color).lerp(new THREE.Color('#ffffff'), .55)
    clothMaterial.wireframe = state.mode === 'mesh'
    clothMaterial.transparent = !mapped && state.fabricKey === 'organza'
    clothMaterial.opacity = clothMaterial.transparent ? .62 : 1
    clothMaterial.needsUpdate = true
    const legend = $('#drape-legend')
    legend.hidden = !mapped
    if (mapped) {
      const strain = state.mode === 'strain'
      legend.children[0].textContent = strain ? '0 %' : text('贴身 0 cm', 'Touching 0 cm')
      legend.children[1].style.background = css(strain ? STRAIN_RAMP : GAP_RAMP)
      legend.children[2].textContent = strain ? '10 %+' : '6 cm+'
    }
    host.dataset.mode = state.mode
    paintMaps(); dirty = true
  }

  let lastStrain = null
  function paintMaps() {
    if (!state.sim) return
    const { strain, gap } = state.sim.measure()
    lastStrain = strain
    if (state.mode === 'strain') for (let i = 0; i < strain.length; i++) ramp(STRAIN_RAMP, strain[i] / .1, colors, i * 3)
    else if (state.mode === 'gap') for (let i = 0; i < gap.length; i++) ramp(GAP_RAMP, gap[i] / 6, colors, i * 3)
    else return
    clothMesh.geometry.attributes.color.needsUpdate = true; dirty = true
  }

  // ------------------------------------------------------- 2D pattern + fit
  function drawPattern() {
    const canvas = $('#drape-pattern'), ctx = canvas.getContext('2d'), pieces = core.patternPieces(state.cloth, lastStrain)
    const W = canvas.width, H = canvas.height, pad = 26, gapX = 34, label = 34
    ctx.clearRect(0, 0, W, H)
    const total = pieces.reduce((sum, p) => sum + p.width, 0), tall = Math.max(...pieces.map(p => p.height))
    const scale = Math.min((W - pad * 2 - gapX * (pieces.length - 1)) / total, (H - pad - label - 8) / tall)
    const tint = [0, 0, 0], shade = s => { ramp(STRAIN_RAMP, s / .1, tint, 0); return `rgb(${tint.map(v => Math.round(v * 255)).join(',')})` }
    const showStrain = state.mode === 'strain'
    let x = (W - (total * scale + gapX * (pieces.length - 1))) / 2
    ctx.lineJoin = 'round'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center'
    for (const piece of pieces) {
      const cx = x + piece.width * scale / 2, top = pad
      ctx.save(); ctx.translate(cx, top)
      const outline = new Path2D()
      if (piece.kind === 'sector') {
        const a0 = Math.PI / 2 - piece.angle / 2, a1 = Math.PI / 2 + piece.angle / 2, oy = -piece.r0 * Math.cos(piece.angle / 2) * scale
        const ring = (inner, outer) => { const p = new Path2D(); p.arc(0, oy, outer * scale, a0, a1); p.arc(0, oy, inner * scale, a1, a0, true); p.closePath(); return p }
        for (let r = 0; r < piece.bands.length - 1; r++) {
          ctx.fillStyle = showStrain ? shade((piece.bands[r].strain + piece.bands[r + 1].strain) / 2) : '#fbf3e7'
          ctx.fill(ring(piece.r0 + piece.bands[r].y, piece.r0 + piece.bands[r + 1].y + .4))
        }
        outline.addPath(ring(piece.r0, piece.r1))
      } else {
        const mid = -(Math.min(...piece.bands.map(b => b.x0)) + Math.max(...piece.bands.map(b => b.x1))) / 2
        for (let r = 0; r < piece.bands.length - 1; r++) {
          const a = piece.bands[r], b = piece.bands[r + 1]
          ctx.fillStyle = showStrain ? shade((a.strain + b.strain) / 2) : '#fbf3e7'
          ctx.beginPath(); ctx.moveTo((a.x0 + mid) * scale, a.y * scale); ctx.lineTo((a.x1 + mid) * scale, a.y * scale)
          ctx.lineTo((b.x1 + mid) * scale, b.y * scale + .6); ctx.lineTo((b.x0 + mid) * scale, b.y * scale + .6); ctx.closePath(); ctx.fill()
        }
        piece.bands.forEach((b, r) => outline[r ? 'lineTo' : 'moveTo']((b.x1 + mid) * scale, b.y * scale))
        for (let r = piece.bands.length - 1; r >= 0; r--) outline.lineTo((piece.bands[r].x0 + mid) * scale, piece.bands[r].y * scale)
        outline.closePath()
        // Grain line down the middle of the piece.
        ctx.strokeStyle = '#a8917d'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(0, piece.height * scale * .12); ctx.lineTo(0, piece.height * scale * .88); ctx.stroke(); ctx.setLineDash([])
      }
      ctx.strokeStyle = '#651c30'; ctx.lineWidth = 1.5; ctx.stroke(outline)
      ctx.restore()
      ctx.fillStyle = '#551627'
      ctx.fillText(`${PIECES[piece.name]?.[isZh() ? 0 : 1] || piece.name} × ${piece.count}`, cx, H - 20)
      ctx.fillStyle = '#806e5f'
      ctx.fillText(`${piece.width.toFixed(0)} × ${piece.height.toFixed(0)} cm`, cx, H - 5)
      x += piece.width * scale + gapX
    }
    $('#drape-pattern-note').textContent = showStrain
      ? text('纸样按 3D 应变着色：红色区域在身上被拉紧。', 'Pieces are tinted by the 3D strain: red areas are pulled tight on the body.')
      : text('净样示意（不含缝份），尺寸随松量、衣长和摆量实时变化。切换到“应变图”可在纸样上看到偏紧的位置。', 'Net pieces without seam allowance; they follow ease, length and flare. Switch to the strain map to see tight areas on the pattern.')
    host.dataset.pieces = pieces.length
  }

  function report() {
    const rows = core.fitReport(state.cloth, state.body, fabricNow())
    $('#drape-fit').innerHTML = `<tr><th>${text('部位', 'Level')}</th><th>${text('身体', 'Body')}</th><th>${text('成衣', 'Garment')}</th><th>${text('松量', 'Ease')}</th><th>${text('判定', 'Verdict')}</th></tr>` +
      (rows.length ? rows.map(r => `<tr data-verdict="${r.verdict}"><td>${LEVELS[r.level][isZh() ? 0 : 1]}</td><td>${r.body.toFixed(1)}</td><td>${r.garment.toFixed(1)}</td><td>${r.ease > 0 ? '+' : ''}${r.ease.toFixed(1)}</td><td><i></i>${VERDICTS[r.verdict][isZh() ? 0 : 1]}${r.stretch ? ` ${r.stretch.toFixed(1)} %` : ''}</td></tr>`).join('')
        : `<tr><td colspan="5">${text('这件衣服不经过胸、腰、臀。', 'This garment does not cross bust, waist or hips.')}</td></tr>`)
    drawPattern()
  }

  // ----------------------------------------------------------------- driving
  function setRunning(on, settled = false) {
    state.running = on; state.settled = settled
    const button = $('#drape-play')
    button.textContent = on ? '⏸ ' + text('暂停模拟', 'Pause') : '▶ ' + text('模拟', 'Simulate')
    button.classList.toggle('on', on); host.dataset.sim = on ? 'running' : 'paused'
    if (!on) { paintMaps(); report() }
    status()
  }
  function status() {
    const el = $('#drape-status')
    el.textContent = state.running ? text('模拟中…', 'Simulating…') : state.settled ? text('已稳定', 'Settled') : text('已暂停', 'Paused')
  }

  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(), plane = new THREE.Plane(), hit = new THREE.Vector3(), local = new THREE.Vector3()
  let drag = null
  const aim = event => {
    const box = renderer.domElement.getBoundingClientRect()
    pointer.set((event.clientX - box.left) / box.width * 2 - 1, -(event.clientY - box.top) / box.height * 2 + 1)
    ray.setFromCamera(pointer, camera)
  }
  renderer.domElement.addEventListener('pointerdown', event => {
    aim(event)
    const found = clothMesh && state.mode !== 'mesh' ? ray.intersectObject(clothMesh, false)[0] : null
    if (found) {
      // Take hold of the cloth particle nearest to the pointer.
      const p = state.cloth.pos, at = turntable.worldToLocal(found.point.clone())
      let best = found.face.a, nearest = Infinity
      for (const i of [found.face.a, found.face.b, found.face.c]) {
        const d = (p[i * 3] - at.x) ** 2 + (p[i * 3 + 1] - at.y) ** 2 + (p[i * 3 + 2] - at.z) ** 2
        if (d < nearest && !state.cloth.pinned[i]) { nearest = d; best = i }
      }
      plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), found.point)
      drag = { cloth: best }
      state.sim.grab = { index: best, x: p[best * 3], y: p[best * 3 + 1], z: p[best * 3 + 2] }
      state.calm = 0; state.frame = 0; setRunning(true)
    } else drag = { x: event.clientX, y: event.clientY }
    renderer.domElement.setPointerCapture(event.pointerId)
  })
  renderer.domElement.addEventListener('pointermove', event => {
    if (!drag) return
    if (drag.cloth !== undefined) {
      aim(event)
      if (ray.ray.intersectPlane(plane, hit)) { turntable.worldToLocal(local.copy(hit)); Object.assign(state.sim.grab, { x: local.x, y: Math.max(1, local.y), z: local.z }) }
    } else {
      orbit.theta -= (event.clientX - drag.x) * .008
      orbit.phi = Math.max(.5, Math.min(1.75, orbit.phi - (event.clientY - drag.y) * .006))
      drag.x = event.clientX; drag.y = event.clientY; placeCamera()
    }
  })
  const release = () => { if (drag && drag.cloth !== undefined && state.sim) state.sim.grab = null; drag = null }
  renderer.domElement.addEventListener('pointerup', release)
  renderer.domElement.addEventListener('pointercancel', release)
  const zoom = factor => { orbit.radius = Math.max(150, Math.min(900, orbit.radius * factor)); placeCamera() }
  renderer.domElement.addEventListener('wheel', event => { if (event.ctrlKey || event.metaKey) { event.preventDefault(); zoom(event.deltaY > 0 ? 1.08 : .93) } }, { passive: false })

  function tick() {
    state.loop = requestAnimationFrame(tick)
    if (!state.visible || document.hidden) return
    if (state.turntable && !drag) { turntable.rotation.y += .008; dirty = true }
    if (state.running && state.sim) {
      const started = performance.now()
      const speed = state.sim.step(1 / 60, 6)
      // On a slow device, give up the second solver pass rather than the frame rate.
      if (performance.now() - started > 14) { if (++state.slow > 20) state.sim.passes = 1 } else state.slow = Math.max(0, state.slow - 1)
      clothMesh.geometry.attributes.position.needsUpdate = true
      clothMesh.geometry.computeVertexNormals()
      state.frame++
      if (state.frame % 8 === 0 && (state.mode === 'strain' || state.mode === 'gap')) paintMaps()
      if (state.frame % 45 === 0 && state.mode === 'strain') drawPattern()
      state.calm = speed < 9 && !state.sim.grab && !state.wind ? state.calm + 1 : 0
      // Stop once the cloth rests, or after 12 s of simulated time on devices
      // where it never quite does, so the page does not keep the CPU busy.
      const idle = !state.sim.grab && !state.wind
      if (idle && ((state.calm >= 45 && state.frame > 90) || state.frame > 720)) setRunning(false, true)
      dirty = true
    }
    if (dirty) { renderer.render(scene, camera); dirty = false }
  }

  // ---------------------------------------------------------------- controls
  const debounce = (fn, ms = 140) => { let timer; return () => { clearTimeout(timer); timer = setTimeout(fn, ms) } }
  const rebuildBody = debounce(() => { buildAvatar(); buildGarment() })
  const rebuildGarment = debounce(buildGarment)
  const restyle = debounce(swapFabric)
  const show = (id, value, unit = 'cm') => { const out = host.querySelector(`output[for="${id}"]`); if (out) out.textContent = value + (unit ? ' ' + unit : '') }
  const setSlider = (id, value, unit) => { const input = $('#' + id); input.value = value; show(id, +input.value, unit) }

  function syncBody() {
    for (const [key] of BODY_FIELDS) setSlider('drape-body-' + key, state.spec[key])
  }
  function syncGarment() {
    const spec = core.GARMENTS[state.design.kind], length = $('#drape-length')
    length.min = spec.range[0]; length.max = spec.range[1]
    setSlider('drape-ease', state.design.ease); setSlider('drape-length', state.design.length); setSlider('drape-flare', Math.round(state.design.flare * 100), '%')
    $('#drape-flare').closest('label').hidden = !['aline', 'dress', 'trousers', 'coat'].includes(state.design.kind)
  }
  function syncFabric() {
    setSlider('drape-gsm', state.fabric.gsm, 'g/m²'); setSlider('drape-bend', Math.round(state.fabric.bend * 100), '%'); setSlider('drape-stretch', state.fabric.stretch, '%')
    host.querySelectorAll('[data-fabric]').forEach(b => b.classList.toggle('on', b.dataset.fabric === state.fabricKey))
  }
  function setColor(color) {
    state.color = color; $('#drape-color').value = color
    host.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('on', b.dataset.color === color))
    paintMaterial()
  }
  function drawWays() {
    $('#drape-ways').innerHTML = state.colorways.map((way, i) => `<button type="button" data-way="${i}" style="--color:${way.color}"><i></i>${esc(fabricName(way.fabricKey))}<span data-remove="${i}" role="button" aria-label="${text('删除', 'Remove')}">×</span></button>`).join('')
  }
  function useScan() {
    const profile = scan?.state?.profile
    if (!profile) return false
    const m = profile.measurements, value = key => m[key]?.valueCm
    state.spec = { height: profile.heightCm, chest: value('chest'), underbust: value('underbust'), waist: value('waist'), hips: value('hips'), shoulder: value('shoulderToShoulder') }
    state.spec = (({ height, chest, underbust, waist, hips, shoulder }) => ({ height, chest, underbust, waist, hips, shoulder }))(core.completeBody(state.spec))
    const preset = $('#drape-preset'); preset.querySelector('[value=scan]').hidden = false; preset.value = 'scan'
    syncBody(); buildAvatar(); buildGarment()
    return true
  }

  host.querySelectorAll('[data-drape-tab]').forEach(tab => tab.onclick = () => {
    host.querySelectorAll('[data-drape-tab]').forEach(t => { const on = t === tab; t.classList.toggle('on', on); t.setAttribute('aria-selected', on) })
    host.querySelectorAll('[data-drape-pane]').forEach(pane => { pane.hidden = pane.dataset.drapePane !== tab.dataset.drapeTab })
  })
  $('#drape-preset').onchange = event => {
    if (event.target.value === 'scan') { useScan(); return }
    const i = +event.target.value
    if (!PRESETS[i]) return
    state.spec = Object.assign({}, PRESETS[i]); syncBody(); buildAvatar(); buildGarment()
  }
  for (const [key] of BODY_FIELDS) $('#drape-body-' + key).oninput = event => {
    state.spec[key] = +event.target.value; show(event.target.id, +event.target.value)
    const preset = $('#drape-preset'); preset.querySelector('[value=custom]').hidden = false; preset.value = 'custom'
    rebuildBody()
  }
  $('#drape-use-scan').onclick = useScan
  $('#drape-kind').onchange = event => {
    const spec = core.GARMENTS[event.target.value]
    Object.assign(state.design, { kind: event.target.value, ease: spec.ease, length: spec.length, flare: spec.flare })
    syncGarment(); buildGarment()
  }
  $('#drape-size').onchange = event => { state.design.size = event.target.value; buildGarment() }
  $('#drape-ease').oninput = event => { state.design.ease = +event.target.value; show('drape-ease', state.design.ease); rebuildGarment() }
  $('#drape-length').oninput = event => { state.design.length = +event.target.value; show('drape-length', state.design.length); rebuildGarment() }
  $('#drape-flare').oninput = event => { state.design.flare = event.target.value / 100; show('drape-flare', +event.target.value, '%'); rebuildGarment() }
  host.querySelectorAll('[data-fabric]').forEach(button => button.onclick = () => {
    state.fabricKey = button.dataset.fabric; state.fabric = Object.assign({}, core.FABRICS[state.fabricKey])
    syncFabric(); swapFabric()
  })
  $('#drape-gsm').oninput = event => { state.fabric.gsm = +event.target.value; show('drape-gsm', state.fabric.gsm, 'g/m²'); restyle() }
  $('#drape-bend').oninput = event => { state.fabric.bend = event.target.value / 100; show('drape-bend', +event.target.value, '%'); restyle() }
  $('#drape-stretch').oninput = event => { state.fabric.stretch = +event.target.value; show('drape-stretch', state.fabric.stretch, '%'); restyle() }
  $('#drape-color').oninput = event => setColor(event.target.value)
  host.querySelectorAll('[data-color]').forEach(button => button.onclick = () => setColor(button.dataset.color))
  $('#drape-save-way').onclick = () => {
    if (state.colorways.some(w => w.color === state.color && w.fabricKey === state.fabricKey)) return
    state.colorways.push({ color: state.color, fabricKey: state.fabricKey, fabric: Object.assign({}, state.fabric) })
    if (state.colorways.length > 6) state.colorways.shift()
    drawWays()
  }
  $('#drape-ways').onclick = event => {
    const remove = event.target.closest('[data-remove]'), way = event.target.closest('[data-way]')
    if (remove) { state.colorways.splice(+remove.dataset.remove, 1); drawWays(); return }
    if (!way) return
    const chosen = state.colorways[+way.dataset.way]
    state.fabricKey = chosen.fabricKey; state.fabric = Object.assign({}, chosen.fabric)
    syncFabric(); swapFabric(); setColor(chosen.color)
  }
  host.querySelectorAll('[data-mode]').forEach(button => button.onclick = () => {
    state.mode = button.dataset.mode
    host.querySelectorAll('[data-mode]').forEach(b => { const on = b === button; b.classList.toggle('on', on); b.setAttribute('aria-checked', on) })
    paintMaterial(); drawPattern()
  })
  $('#drape-avatar').onchange = event => { state.avatar = event.target.checked; avatarMesh.visible = state.avatar; dirty = true }
  $('#drape-play').onclick = () => { state.calm = 0; state.frame = 0; setRunning(!state.running) }
  $('#drape-reset').onclick = buildGarment
  host.querySelectorAll('[data-drape-view]').forEach(button => button.onclick = () => { turntable.rotation.y = 0; orbit.theta = +button.dataset.drapeView; orbit.phi = 1.42; placeCamera() })
  $('#drape-zoom-in').onclick = () => zoom(.85)
  $('#drape-zoom-out').onclick = () => zoom(1.18)
  $('#drape-turn').onclick = event => { state.turntable = !state.turntable; event.currentTarget.classList.toggle('on', state.turntable) }
  $('#drape-wind').onclick = event => {
    state.wind = !state.wind; event.currentTarget.classList.toggle('on', state.wind)
    state.sim.wind = state.wind ? 260 : 0; state.calm = 0; state.frame = 0; setRunning(true)
  }
  const download = (blob, name) => {
    const url = URL.createObjectURL(blob), a = document.createElement('a')
    a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  $('#drape-shot').onclick = () => { renderer.render(scene, camera); renderer.domElement.toBlob(blob => blob && download(blob, 'haute-couture-3d.png'), 'image/png') }
  $('#drape-obj').onclick = () => {
    const meshes = [{ name: 'garment-' + state.design.kind, positions: state.cloth.pos, indices: state.cloth.tris }]
    if (state.avatar) meshes.push(...core.bodyMeshes(state.body).map(m => ({ name: 'avatar-' + m.name, positions: m.positions, indices: m.indices })))
    download(new Blob([core.exportOBJ(meshes)], { type: 'text/plain' }), `haute-couture-${state.design.kind}.obj`)
  }

  new ResizeObserver(resize).observe(stage)
  new IntersectionObserver(entries => { state.visible = entries[0].isIntersecting; dirty = true }).observe(stage)
  resize(); syncGarment(); buildAvatar(); buildGarment(); setColor(state.color); tick()

  const api = {
    state, useScan,
    // Offers the photo measurements once the scan has produced a profile.
    offerScan() { $('#drape-use-scan').hidden = !scan?.state?.profile },
    dispose() { cancelAnimationFrame(state.loop); renderer.dispose() }
  }
  return api
}
