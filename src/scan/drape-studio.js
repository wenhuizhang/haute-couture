// 3D virtual fitting room: an adjustable, posable avatar, up to three layers
// of garments cut from the flat pattern, live cloth simulation, fabric presets
// and prints, trims, strain and fit maps, colourways, an editable 2D pattern,
// snapshots and OBJ export.
// The physics lives in src/client/drape-core.js; this file is the interface.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { text, fill, loadWords } from './words.js'

const core = globalThis.DrapeCore
const runtime = () => globalThis.FormStyleRuntime || {}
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
// Garments are worn in three layers, inside first.
const SLOTS = [
  { id: 'bottom', kinds: ['circle', 'semicircle', 'aline', 'pencil', 'trousers'], fabric: 'wool', color: '#26354a' },
  { id: 'top', kinds: ['bodice', 'dress'], fabric: 'wool', color: '#64172c' },
  { id: 'outer', kinds: ['jacket', 'coat'], fabric: 'tweed', color: '#736d63' }
]
const PALETTE = ['64172c', 'a85c65', 'd8b0a6', 'f2e6d8', '2a2020', '111827', '26354a', '667085', '736d63', 'd8d0c3', '7f9b86', '173f35', '204b7a', '5b2b66', 'b58b2a', 'faf8f3']
const SEAM_COLORS = { side: '#2f7fa8', inseam: '#3f9a62', underarm: '#3f9a62', armhole: '#d07a1f', crotch: '#8d55a8', collar: '#c2467f' }
const LIMIT = { girth: 30, hem: 70, sleeve: 25, cuff: 15 }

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
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const lerp = (a, b, t) => a + (b - a) * t

// ------------------------------------------------------------------ textures
// The weave of a fabric as brightness 0 … 1 at pixel (x, y) of a 128 px tile.
function weaveAt(key, x, y, noise) {
  if (key === 'wool') return .9 + .1 * Math.sin((x + y) * Math.PI / 4) + (noise() - .5) * .06
  if (key === 'denim') return .78 + .2 * Math.sin((x + y) * Math.PI / 4) + (noise() - .5) * .14
  if (key === 'tweed') return .74 + .12 * Math.sign(Math.sin(x * Math.PI / 8) * Math.sin(y * Math.PI / 8)) + (noise() - .5) * .3
  if (key === 'linen') return .86 + .07 * Math.sin(x * Math.PI / 2) * Math.sin(y * Math.PI / 2) + (noise() - .5) * .12
  if (key === 'velvet') return .8 + (noise() - .5) * .22
  if (key === 'organza') return .9 + .1 * Math.max(Math.sin(x * Math.PI / 4), Math.sin(y * Math.PI / 4))
  if (key === 'leather') return .85 + .12 * Math.sin(x * .7 + Math.sin(y * .5) * 2) * Math.sin(y * .6) + (noise() - .5) * .08
  if (key === 'jersey') return .88 + .1 * Math.sin(x * Math.PI / 2)
  return .95 + .05 * Math.sin(y * Math.PI / 32 + Math.sin(x * .1))
}
const WEAVE_TILE = { tweed: 5, leather: 9, silk: 24, velvet: 6 }      // cm per repeat; 3 otherwise
const weaveCache = {}
function weaveTile(key) {
  if (weaveCache[key]) return weaveCache[key]
  const size = 128, canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), ctx = canvas.getContext('2d')
  const image = ctx.createImageData(size, size), data = image.data
  let seed = 7
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = clamp(weaveAt(key, x, y, noise) * 255, 0, 255), k = (y * size + x) * 4
    data[k] = data[k + 1] = data[k + 2] = c; data[k + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  return weaveCache[key] = canvas
}
// The printed motif, one repeat on a square canvas: base colour, print colour.
function drawPrint(ctx, size, print, base) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = ctx.strokeStyle = print.color
  const u = size / 8
  if (print.type === 'stripes') { ctx.fillRect(0, 0, u * 2, size); ctx.fillRect(u * 4, 0, u * .6, size) }
  else if (print.type === 'checks') {
    ctx.globalAlpha = .55; ctx.fillRect(0, 0, u * 3, size); ctx.fillRect(0, 0, size, u * 3)
    ctx.globalAlpha = .9; ctx.fillRect(u * 5, 0, u * .5, size); ctx.fillRect(0, u * 5, size, u * .5); ctx.globalAlpha = 1
  } else if (print.type === 'dots') {
    for (const [x, y] of [[2, 2], [6, 6]]) { ctx.beginPath(); ctx.arc(x * u, y * u, u * 1.05, 0, Math.PI * 2); ctx.fill() }
  } else if (print.type === 'houndstooth') {
    // The classic four-by-four tooth, drawn twice across the repeat.
    const tooth = ['1100', '1110', '0111', '1011'], cell = size / 8
    for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 8; gx++) {
      if (tooth[gy % 4][gx % 4] === '1') ctx.fillRect(gx * cell, gy * cell, cell + .5, cell + .5)
    }
  } else if (print.type === 'image' && print.image) ctx.drawImage(print.image, 0, 0, size, size)
}

// Cloth as it is drawn, here and on the colour page.
export function clothMaterial() {
  const material = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, roughness: .8, envMapIntensity: .9 })
  // Armholes and necklines are trimmed in the shader along the zero line of
  // the `cut` field, which gives a smooth edge on a coarse mesh. `under` does
  // the same for cloth that pokes through a garment worn over it.
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float cut;\nattribute float under;\nvarying float vCut;\nvarying float vUnder;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = cut;\nvUnder = under;')
    shader.fragmentShader = 'varying float vCut;\nvarying float vUnder;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', 'if (vCut > 0.0 || vUnder > 0.0) discard;\n#include <clipping_planes_fragment>')
  }
  return material
}
// The weave of a fabric as a relief that repeats over the cloth.
export function bumpTexture(key) {
  const texture = new THREE.CanvasTexture(weaveTile(key)), tile = WEAVE_TILE[key] || 3
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(1 / tile, 1 / tile)
  return texture
}

export async function mountDrape(host, scan) {
  if (!host || host.dataset.mounted || !core) return null
  host.dataset.mounted = '1'
  await loadWords()
  const atlas = runtime().D || []
  const name = item => text(item.zh, item.en)
  const newLayer = (slot, kind) => {
    const spec = kind ? core.GARMENTS[kind] : null, def = SLOTS[slot]
    return {
      slot, kind: kind || '', size: '', ease: spec?.ease ?? 0, length: spec?.length ?? 60, flare: spec?.flare ?? 0,
      slit: 0, slitRight: 0, vent: 0, neck: 'boat', front: 'closed', buttons: kind === 'coat' ? 4 : 3, trims: true, adjust: {}, points: [],
      fabricKey: def.fabric, fabric: Object.assign({}, core.FABRICS[def.fabric]), color: def.color,
      print: { type: 'solid', color: '#f2e6d8', size: 8, image: null },
      cloth: null, sim: null, mesh: null, material: null, trim: null, extras: null, colors: null, started: false, frame: 0, calm: 0, strain: null
    }
  }
  const state = {
    spec: Object.assign({}, PRESETS[4]), preset: 4,
    layers: [newLayer(0, ''), newLayer(1, 'dress'), newLayer(2, '')], active: 1, colorways: [],
    mode: 'fabric', avatar: true, seams: false, selfCollide: true, running: true, settled: false, turntable: false, wind: false,
    poseKey: 'a', pose: Object.assign({}, core.DEFAULT_POSE), blend: null, walking: false, phase: 0,
    body: null, frame: 0, visible: true, slow: 0, lite: false, drawn: 0
  }
  const layer = () => state.layers[state.active]
  const worn = () => state.layers.filter(l => l.cloth)
  // A fitted top goes inside the skirt or trousers; a dress is worn over them.
  const tucked = l => l.kind === 'bodice' && !!state.layers[0].kind

  const slider = (id, label, min, max, step, value, unit = 'cm') => `<label class="drape-field"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"><output for="${id}">${value}${unit ? ' ' + unit : ''}</output></label>`
  const choice = (id, label, options) => `<label class="drape-field"><span>${label}</span><select id="${id}">${options.map(([value, title]) => `<option value="${value}">${esc(title)}</option>`).join('')}</select></label>`
  const BODY_FIELDS = [
    ['height', text('身高', 'Height')], ['chest', text('胸围', 'Bust')], ['underbust', text('下胸围', 'Underbust')],
    ['waist', text('腰围', 'Waist')], ['hips', text('臀围', 'Hips', 'Hip')], ['shoulder', text('肩宽', 'Shoulder width')]
  ]
  const SLOT_NAMES = [text('下装', 'Bottom'), text('上装', 'Top'), text('外套', 'Outerwear')]
  const POSE_NAMES = { a: text('A 字站姿', 'A-pose'), relaxed: text('自然垂臂', 'Arms down'), open: text('抬臂', 'Arms raised'), t: text('平举', 'T-pose'), stride: text('迈步', 'Stride'), wide: text('分腿站立', 'Wide stance') }
  const PRINT_NAMES = { solid: text('纯色', 'Solid'), stripes: text('条纹', 'Stripes'), checks: text('格纹', 'Checks'), dots: text('波点', 'Polka dots'), houndstooth: text('千鸟格', 'Houndstooth'), image: text('图片', 'Image') }
  const PIECES = {
    'skirt-panel': text('裙片', 'Skirt panel'), 'skirt-front': text('前裙片', 'Skirt front'), 'skirt-back': text('后裙片', 'Skirt back'),
    front: text('前片', 'Front'), back: text('后片', 'Back'), sleeve: text('袖片', 'Sleeve'),
    'trouser-front': text('前裤片', 'Trouser front'), 'trouser-back': text('后裤片', 'Trouser back'),
    collar: text('领子', 'Collar'), lapel: text('驳头挂面', 'Lapel facing')
  }
  // Seams that the sewing tool can unpick from the hem, and where each is kept.
  const SEAMS = [['slit', text('左侧缝', 'Left side seam')], ['slitRight', text('右侧缝', 'Right side seam')], ['vent', text('后中缝', 'Centre back seam')]]
  const HINTS = {
    edit: text('拖动圆点修改纸样 · 双击轮廓线添加控制点 · 双击控制点删除', 'Drag a dot to reshape the pattern · double-click the outline to add a point · double-click a point to remove it'),
    sew: text('沿缝线向上拖动标记，从下摆拆开缝线；向下拖回即重新缝合。', 'Drag the marker up a seam to unpick it from the hem; drag it back down to sew it up again.')
  }
  const VERDICTS = {
    'too-tight': text('过紧', 'Too tight'), stretched: text('需拉伸', 'Needs stretch'), close: text('贴体', 'Close'),
    fitted: text('合体', 'Fitted'), relaxed: text('宽松', 'Relaxed'), loose: text('很宽松', 'Loose')
  }
  const LEVELS = { chest: text('胸围', 'Bust'), waist: text('腰围', 'Waist'), hips: text('臀围', 'Hips', 'Hip') }
  const MARKS = {
    waist: text('腰', 'Waist', 'Waist level'), hips: text('臀', 'Hip', 'Hip level'), midThigh: text('大腿中部', 'Mid-thigh'), knee: text('膝', 'Knee'),
    calf: text('小腿', 'Calf'), ankle: text('脚踝', 'Ankle'), floor: text('脚踝', 'Ankle'), wrist: text('手腕', 'Wrist'), shoulder: text('肩宽', 'Shoulder width')
  }
  const LENGTHS = { hem: text('下摆', 'Hem'), sleeve: text('袖长', 'Sleeve', 'Sleeve length'), shoulder: text('肩宽', 'Shoulder width') }
  const TABS = [['avatar', text('人台', 'Avatar')], ['garment', text('服装', 'Garment')], ['fabric', text('面料', 'Fabric')], ['color', text('颜色', 'Color')], ['view', text('显示', 'Display')]]

  host.innerHTML = `
    <div class="drape">
      <div class="drape-bar" role="toolbar">
        <button type="button" id="drape-play" class="on"></button>
        <button type="button" id="drape-reset">↺ ${text('重新垂落', 'Re-drape')}</button>
        <span class="drape-gap"></span>
        <button type="button" data-drape-view="0">${text('正面', 'Front', 'Front view')}</button>
        <button type="button" data-drape-view="${Math.PI / 2}">${text('侧面', 'Side', 'Side view')}</button>
        <button type="button" data-drape-view="${Math.PI}">${text('背面', 'Back', 'Back view')}</button>
        <button type="button" id="drape-zoom-in" aria-label="+">＋</button>
        <button type="button" id="drape-zoom-out" aria-label="−">－</button>
        <span class="drape-gap"></span>
        <button type="button" id="drape-turn">${text('转台', 'Turntable')}</button>
        <button type="button" id="drape-wind">${text('风', 'Wind')}</button>
        <button type="button" id="drape-walk">${text('走动', 'Walk')}</button>
        <span class="drape-gap"></span>
        <button type="button" id="drape-shot">PNG ↓</button>
        <button type="button" id="drape-obj">OBJ ↓</button>
      </div>
      <div class="drape-main">
        <div class="drape-stage" id="drape-stage">
          <p class="drape-status" id="drape-status" role="status"></p>
          <div class="drape-legend" id="drape-legend" hidden><span></span><i></i><span></span></div>
          <p class="drape-hint">${text('拖动空白处旋转 · 拖动布料可拉扯 · Ctrl + 滚轮缩放', 'Drag the background to orbit · drag the cloth to pull it · Ctrl + wheel to zoom')}</p>
        </div>
        <aside class="drape-panel">
          <div class="drape-tabs" role="tablist">
            ${TABS.map(([id, label], i) => `<button type="button" role="tab" data-drape-tab="${id}" aria-selected="${i === 1}" class="${i === 1 ? 'on' : ''}">${label}</button>`).join('')}
          </div>
          <div class="drape-layers" id="drape-layers" role="tablist"></div>
          <div class="drape-pane" data-drape-pane="avatar" hidden>
            <label class="drape-field"><span>${text('身形', 'Body shape')}</span><select id="drape-preset">
              ${PRESETS.map((_, i) => `<option value="${i}" ${i === 4 ? 'selected' : ''}>${esc(atlas[i]?.[0] || 'Profile ' + (i + 1))}</option>`).join('')}
              <option value="scan" hidden>${text('照片量体结果', 'Photo measurements')}</option>
              <option value="custom" hidden>—</option>
            </select></label>
            ${BODY_FIELDS.map(([key, label]) => slider('drape-body-' + key, label, core.LIMITS[key][0], core.LIMITS[key][1], .5, state.spec[key])).join('')}
            ${choice('drape-pose', text('姿势', 'Pose'), Object.entries(POSE_NAMES))}
            <button type="button" id="drape-use-scan" hidden>${text('照片量体结果', 'Photo measurements')}</button>
          </div>
          <div class="drape-pane" data-drape-pane="garment">
            ${choice('drape-kind', text('款式', 'Style'), [])}
            <div id="drape-design">
              <label class="drape-field"><span>${text('尺码', 'Size')}</span><select id="drape-size"><option value="">${text('量身定制', 'Made to measure')}</option>${Object.entries(core.SIZES).map(([size, g]) => `<option value="${size}">${size} · ${g.join(' / ')}</option>`).join('')}</select></label>
              ${slider('drape-ease', text('松量', 'Ease'), -10, 30, .5, 0)}
              ${slider('drape-length', text('衣长', 'Length', 'Garment length'), 30, 140, 1, 60)}
              ${slider('drape-flare', text('摆量', 'Flare'), 0, 100, 5, 0, '%')}
              ${slider('drape-slit', text('开衩', 'Slit'), 0, 60, 1, 0)}
              ${choice('drape-neck', text('领型', 'Neckline'), [['boat', text('一字领', 'Boat neck')], ['v', text('V 领', 'V-neck')], ['round', text('圆领', 'Round neck')]])}
              ${choice('drape-front', text('门襟', 'Front opening'), [['closed', text('系扣', 'Buttoned')], ['open', text('敞开', 'Open')]])}
              ${slider('drape-buttons', text('纽扣', 'Buttons'), 0, 8, 1, 3, '')}
              <label class="drape-check"><input type="checkbox" id="drape-trims" checked> ${text('拉链', 'Zipper')}</label>
              <button type="button" id="drape-unedit" hidden>↺ ${text('还原纸样', 'Reset pattern')}</button>
            </div>
          </div>
          <div class="drape-pane" data-drape-pane="fabric" hidden>
            <div class="drape-chips" id="drape-fabrics">${Object.keys(core.FABRICS).map(key => `<button type="button" data-fabric="${key}">${name(core.FABRICS[key])}</button>`).join('')}</div>
            ${slider('drape-gsm', text('克重', 'Weight'), 30, 700, 10, 260, 'g/m²')}
            ${slider('drape-bend', text('硬挺度', 'Stiffness'), 0, 100, 1, 42, '%')}
            ${slider('drape-stretch', text('弹性', 'Stretch'), 0, 60, .5, 4, '%')}
          </div>
          <div class="drape-pane" data-drape-pane="color" hidden>
            <label class="drape-field"><span>${text('颜色', 'Color')}</span><input type="color" id="drape-color" value="#64172c"></label>
            <div class="drape-swatches" id="drape-swatches">${PALETTE.map(c => `<button type="button" data-color="#${c}" style="--color:#${c}" aria-label="#${c}"></button>`).join('')}</div>
            ${choice('drape-print', text('印花', 'Print'), Object.entries(PRINT_NAMES))}
            <div id="drape-print-options" hidden>
              <label class="drape-field" id="drape-print-color-field"><span>${text('印花颜色', 'Print color')}</span><input type="color" id="drape-print-color" value="#f2e6d8"></label>
              ${slider('drape-print-size', text('花型大小', 'Print size'), 2, 40, 1, 8)}
              <label class="drape-file" id="drape-print-file" hidden>${text('选择图片', 'Choose image')} ↑<input type="file" id="drape-print-image" accept="image/jpeg,image/png,image/webp" hidden></label>
            </div>
            <button type="button" id="drape-save-way">＋ ${text('保存配色', 'Save colorway')}</button>
            <div class="drape-ways" id="drape-ways"></div>
          </div>
          <div class="drape-pane" data-drape-pane="view" hidden>
            <div class="drape-modes" id="drape-modes" role="radiogroup">
              ${[['fabric', text('面料', 'Fabric')], ['strain', text('应变图', 'Strain map')], ['gap', text('贴体图', 'Fit map')], ['mesh', text('网格', 'Mesh')]].map(([id, label]) => `<button type="button" role="radio" data-mode="${id}" aria-checked="${id === 'fabric'}" class="${id === 'fabric' ? 'on' : ''}">${label}</button>`).join('')}
            </div>
            <label class="drape-check"><input type="checkbox" id="drape-avatar" checked> ${text('显示人台', 'Show avatar')}</label>
            <label class="drape-check"><input type="checkbox" id="drape-seams"> ${text('显示缝线', 'Show seams')}</label>
            <label class="drape-check"><input type="checkbox" id="drape-self" checked> ${text('布料自碰撞', 'Cloth self-collision')}</label>
          </div>
        </aside>
      </div>
      <div class="drape-lower">
        <div class="drape-card">
          <div class="drape-card-head"><h4>2D · ${text('纸样', 'Pattern')}</h4><div class="drape-tools" role="group" aria-label="${text('纸样', 'Pattern')}"><button type="button" data-pattern-tool="edit" class="on" aria-pressed="true">${text('改点', 'Edit points')}</button><button type="button" data-pattern-tool="sew" aria-pressed="false">${text('缝合', 'Sew', 'Sewing tool')}</button></div></div>
          <canvas id="drape-pattern" width="1800" height="840"></canvas>
          <p class="drape-note" id="drape-pattern-hint">${HINTS.edit}</p>
          <p class="drape-seams" id="drape-seam-list" hidden></p>
        </div>
        <div class="drape-card"><h4>${text('合体度', 'Fit')}</h4><table class="drape-fit" id="drape-fit"></table><p class="drape-note">${text('全部在浏览器内计算，不上传。', 'Computed entirely in this browser; nothing is uploaded.')} ${text('示意模拟，裁剪前仍需试做坯布样衣。', 'An approximation: make a toile before cutting cloth.')}</p></div>
      </div>
    </div>`

  const $ = selector => host.querySelector(selector)
  const stage = $('#drape-stage')

  // ------------------------------------------------------------------ scene
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.localClippingEnabled = true
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1.05
  stage.prepend(renderer.domElement)
  const scene = new THREE.Scene()
  // A studio room lights the cloth from all sides, so sheen and folds read properly.
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture
  scene.environmentIntensity = .55
  const camera = new THREE.PerspectiveCamera(28, 1, 5, 3000)
  const orbit = { theta: .45, phi: 1.42, radius: 440, target: new THREE.Vector3(0, 86, 0) }
  scene.add(new THREE.HemisphereLight(0xfff6ea, 0x8a7378, .9))
  const key = new THREE.DirectionalLight(0xffffff, 2.3)
  key.position.set(110, 260, 190); key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -130, right: 130, top: 215, bottom: -20, near: 50, far: 700 })
  key.shadow.bias = -.0005; key.shadow.normalBias = .7; key.shadow.radius = 5
  scene.add(key)
  const rim = new THREE.DirectionalLight(0xffe2d2, .8); rim.position.set(-160, 140, -200); scene.add(rim)
  const turntable = new THREE.Group(); scene.add(turntable)
  const floor = new THREE.Mesh(new THREE.CircleGeometry(78, 64), new THREE.MeshStandardMaterial({ color: 0xb9ab9b, roughness: 1, envMapIntensity: .3 }))
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; turntable.add(floor)
  const edge = new THREE.Mesh(new THREE.RingGeometry(77, 78, 64), new THREE.MeshBasicMaterial({ color: 0x68182d }))
  edge.rotation.x = -Math.PI / 2; edge.position.y = .05; turntable.add(edge)
  const skin = new THREE.MeshStandardMaterial({ color: 0xcdb7a4, roughness: .7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2, envMapIntensity: .6 })
  // A top worn with a skirt or trousers is tucked in: it is not drawn below this plane.
  const tuck = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  const buttonGeometry = new THREE.CylinderGeometry(.95, .95, .3, 20)
  let avatarMesh = null, dirty = true

  function placeCamera() {
    const s = Math.sin(orbit.phi)
    camera.position.set(orbit.target.x + orbit.radius * s * Math.sin(orbit.theta), orbit.target.y + orbit.radius * Math.cos(orbit.phi), orbit.target.z + orbit.radius * s * Math.cos(orbit.theta))
    camera.lookAt(orbit.target); dirty = true
    biasLayers()
  }
  // Cloth is a sheet of points, so a fold of an inner garment can poke a few
  // centimetres through the garment worn over it. Each layer is therefore
  // drawn that much nearer to the camera than the layer underneath.
  function biasLayers() {
    const perCm = camera.near / (orbit.radius * orbit.radius) * 16777216
    let depth = 0
    for (const l of state.layers) {
      if (!l.material) continue
      if (l.cloth && !tucked(l)) depth++
      const units = -Math.max(0, depth - 1) * 3 * perCm
      l.material.polygonOffset = true; l.material.polygonOffsetUnits = units
      if (l.trim) l.trim.polygonOffsetUnits = units - .6 * perCm
      l.extras?.bias(units - .6 * perCm)
    }
  }
  function resize() {
    const width = Math.max(260, stage.clientWidth), height = Math.max(380, Math.min(620, Math.round(width * 1.05)))
    renderer.setSize(width, height); camera.aspect = width / height; camera.updateProjectionMatrix(); dirty = true
  }

  // ----------------------------------------------------------------- avatar
  function avatarPositions(target) {
    const parts = core.bodyMeshes(state.body)
    let v = 0
    for (const part of parts) { target.set(part.positions, v); v += part.positions.length }
    return parts
  }
  function buildAvatar() {
    state.body = core.makeBody(state.spec, state.pose)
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
    avatarMesh.castShadow = avatarMesh.receiveShadow = true; avatarMesh.visible = state.avatar; avatarMesh.frustumCulled = false
    turntable.add(avatarMesh)
    orbit.target.y = state.body.H * .5
    orbit.radius = Math.max(orbit.radius, state.body.H * 2.2)
    placeCamera()
  }
  // Moves the avatar into a pose and tells every garment about the new body.
  function applyPose(pose) {
    state.pose = pose
    state.body = core.makeBody(state.spec, pose)
    avatarPositions(avatarMesh.geometry.attributes.position.array)
    avatarMesh.geometry.attributes.position.needsUpdate = true
    avatarMesh.geometry.computeVertexNormals()
    for (const l of state.layers) if (l.sim) l.sim.setBody(state.body)
    dirty = true
  }

  // ----------------------------------------------------------------- layers
  const designOf = l => ({ kind: l.kind, ease: l.ease, length: l.length, flare: l.flare, slit: l.slit, slitRight: l.slitRight, vent: l.vent, neck: l.neck, front: l.front, buttons: l.buttons, adjust: l.adjust, points: l.points.map(pt => [pt.level, pt.delta]) })
  const fabricOf = l => Object.assign({}, core.FABRICS[l.fabricKey], l.fabric)
  function dropLayer(l) {
    if (l.mesh) { turntable.remove(l.mesh); l.mesh.geometry.dispose() }
    if (l.extras) { turntable.remove(l.extras.group); l.extras.dispose() }
    l.mesh = l.extras = l.cloth = l.sim = l.strain = null; l.started = false; l.frame = 0
  }
  // Cuts the garment of one layer again. Everything worn over it is cut again
  // too, because it has to be draped over the new shape.
  function buildLayer(index) {
    // Garments are cut and put on in the A-pose; the avatar then moves back
    // into the pose it was in, taking the cloth with it.
    if (state.blend || state.walking || state.poseKey !== 'a') {
      applyPose(Object.assign({}, core.DEFAULT_POSE)); state.phase = 0
      state.blend = { from: state.pose, to: state.walking ? core.walkPose(0) : Object.assign({}, core.DEFAULT_POSE, core.POSES[state.poseKey]), t: -1 }
    }
    for (let i = index; i < state.layers.length; i++) {
      const l = state.layers[i]
      dropLayer(l)
      if (!l.kind) continue
      const spec = core.GARMENTS[l.kind]
      l.length = clamp(l.length, spec.range[0], spec.range[1])
      const designBody = l.size ? core.makeBody(core.sizedBody(state.spec, l.size)) : core.makeBody(state.spec)
      const cloth = l.cloth = core.buildGarment(designBody, designOf(l)), geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(cloth.pos, 3))
      geometry.setAttribute('uv', new THREE.BufferAttribute(cloth.uv, 2))
      geometry.setAttribute('cut', new THREE.BufferAttribute(cloth.cut, 1))
      geometry.setAttribute('under', new THREE.BufferAttribute(new Float32Array(cloth.n).fill(-1), 1))
      l.colors = new Float32Array(cloth.n * 3).fill(1)
      geometry.setAttribute('color', new THREE.BufferAttribute(l.colors, 3))
      geometry.setIndex(new THREE.BufferAttribute(cloth.tris, 1)); geometry.computeVertexNormals()
      l.material ||= clothMaterial()
      l.trim ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })
      l.material.clippingPlanes = l.trim.clippingPlanes = tucked(l) ? [tuck] : []
      l.material.clipShadows = true
      l.mesh = new THREE.Mesh(geometry, l.material)
      l.mesh.castShadow = l.mesh.receiveShadow = true; l.mesh.frustumCulled = false; l.mesh.visible = false
      l.mesh.userData.layer = i
      turntable.add(l.mesh)
      l.extras = makeExtras(l)
      turntable.add(l.extras.group)
      paintMaterial(l)
    }
    tuck.constant = -(state.body.L.waist - .8)
    biasLayers()
    stir()
    setRunning(true); report()
    host.dataset.garment = layer().kind || 'none'
    host.dataset.layers = worn().map(l => l.kind).join(' ')
    host.dataset.particles = worn().reduce((sum, l) => sum + l.cloth.n, 0)
  }
  // The layers a garment lies on. A tucked top and the skirt over it meet only at the waist.
  const below = l => tucked(l) ? [] : state.layers.slice(0, l.slot).filter(x => x.cloth)
  const shellFor = l => { const under = below(l); return under.length ? core.envelope(under.map(x => x.cloth), state.body, .35 + Math.max(...under.map(x => fabricOf(x).thickness)), l.cloth) : null }
  // Folds of an inner garment that stand out through the garment over it are
  // not drawn: every layer is trimmed against the visible cloth of the layers above.
  function trimLayers() {
    const covers = state.layers.map(l => l.started && !tucked(l) && state.mode !== 'mesh' ? core.cover(l.cloth, state.body) : null)
    state.layers.forEach((l, i) => {
      if (!l.started) return
      const under = l.mesh.geometry.attributes.under, over = covers.slice(i + 1).filter(Boolean)
      if (over.length) core.pokeThrough(l.cloth, state.body, over, under.array); else if (l.trimmed) under.array.fill(-1); else return
      l.trimmed = over.length > 0; under.needsUpdate = true
    })
  }
  // A layer starts to fall once the layers under it have found their shape.
  function startLayer(l) {
    l.sim = core.createSim(l.cloth, state.body, fabricOf(l), { shell: shellFor(l), selfCollide: state.selfCollide })
    l.sim.wind = state.wind ? 260 : 0
    l.started = true; l.frame = 0; l.mesh.visible = true
    showExtras(l)
  }
  // Keeps the draped shape and only changes how the cloth behaves from here on.
  function swapFabric(l) {
    if (l.started) { const shell = l.sim.shell; l.sim = core.createSim(l.cloth, state.body, fabricOf(l), { shell, selfCollide: state.selfCollide }); l.sim.wind = state.wind ? 260 : 0 }
    stir(); setRunning(true); paintMaterial(l); report()
  }

  function printTexture(l) {
    const solid = l.print.type === 'solid' || (l.print.type === 'image' && !l.print.image)
    const tile = WEAVE_TILE[l.fabricKey] || 3, period = solid ? tile : Math.max(tile, Math.round(l.print.size / tile) * tile)
    const size = solid ? 128 : 512, canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), ctx = canvas.getContext('2d')
    drawPrint(ctx, size, solid ? { type: 'solid' } : l.print, l.color)
    // The weave shades the print, as thread does on real cloth.
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = ctx.createPattern(weaveTile(l.fabricKey), 'repeat')
    const repeats = period / tile
    ctx.save(); ctx.scale(size / (128 * repeats), size / (128 * repeats)); ctx.fillRect(0, 0, 128 * repeats, 128 * repeats); ctx.restore()
    const texture = new THREE.CanvasTexture(canvas)
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    texture.repeat.set(1 / period, 1 / period)
    return texture
  }
  function paintMaterial(l) {
    if (!l.material) return
    const f = fabricOf(l), mapped = state.mode === 'strain' || state.mode === 'gap', m = l.material
    m.map?.dispose(); m.bumpMap?.dispose()
    m.map = mapped ? null : printTexture(l)
    m.bumpMap = mapped ? null : bumpTexture(l.fabricKey)
    m.bumpScale = 1.2 + f.thickness * 14
    m.vertexColors = mapped
    m.color.set('#ffffff')
    m.roughness = mapped ? .9 : f.rough
    m.sheen = mapped ? 0 : f.sheen
    m.sheenRoughness = .45
    m.sheenColor.set(l.color).lerp(new THREE.Color('#ffffff'), .55)
    m.clearcoat = !mapped && l.fabricKey === 'leather' ? .35 : 0
    m.wireframe = state.mode === 'mesh'
    m.transparent = !mapped && l.fabricKey === 'organza'
    m.opacity = m.transparent ? .62 : 1
    m.needsUpdate = true
    showExtras(l)
    dirty = true
  }
  // Trims are drawn on cloth that has started to fall, in the fabric view only.
  function showExtras(l) { if (l.extras) l.extras.group.visible = state.mode === 'fabric' && l.started }
  function paintLegend() {
    const mapped = state.mode === 'strain' || state.mode === 'gap', legend = $('#drape-legend')
    legend.hidden = !mapped
    if (mapped) {
      const strain = state.mode === 'strain'
      legend.children[0].textContent = strain ? '0 %' : '0 cm'
      legend.children[1].style.background = css(strain ? STRAIN_RAMP : GAP_RAMP)
      legend.children[2].textContent = strain ? '10 %+' : '6 cm+'
    }
    host.dataset.mode = state.mode
  }
  function paintMaps() {
    for (const l of state.layers) {
      if (!l.sim) continue
      const { strain, gap } = l.sim.measure()
      l.strain = strain
      if (state.mode === 'strain') for (let i = 0; i < strain.length; i++) ramp(STRAIN_RAMP, strain[i] / .1, l.colors, i * 3)
      else if (state.mode === 'gap') for (let i = 0; i < gap.length; i++) ramp(GAP_RAMP, gap[i] / 6, l.colors, i * 3)
      else continue
      l.mesh.geometry.attributes.color.needsUpdate = true; dirty = true
    }
  }

  // ------------------------------------------------------------------ trims
  // Collar and lapels, buttons, zips and seam lines sit on the cloth and are
  // rebuilt from its particles whenever it moves.
  function makeExtras(l) {
    const cloth = l.cloth, d = cloth.details || {}, group = new THREE.Group(), tube = cloth.tubes[0]
    const pos = cloth.pos, normalOf = () => l.mesh.geometry.attributes.normal.array
    const P = new THREE.Vector3(), Q = new THREE.Vector3(), T = new THREE.Vector3(), S = new THREE.Vector3(), Nv = new THREE.Vector3()
    // The cloth normal at a particle; the mesh is wound so that it faces outwards.
    const outward = (i, out) => { const n = normalOf(), k = i * 3; return out.set(n[k], n[k + 1], n[k + 2]) }
    // Ribbons: strips a few millimetres wide that follow a line of particles.
    const lines = []
    const ribbon = (points, half, lift, color) => { if (points && points.length > 1) lines.push({ points, half, lift, color: new THREE.Color(color) }) }
    const dark = new THREE.Color(l.color).multiplyScalar(.45).getStyle()
    if (l.trims && d.zipper) ribbon(d.zipper, .32, .22, '#3a3434')
    if (d.placket && l.front !== 'open') ribbon(d.placket, .14, .2, dark)
    if (state.seams) for (const seam of cloth.seams || []) ribbon(seam.points, .2, .3, SEAM_COLORS[seam.kind] || '#2f7fa8')
    let ribbonMesh = null
    const count = lines.reduce((sum, line) => sum + line.points.length, 0)
    if (count) {
      const geometry = new THREE.BufferGeometry(), positions = new Float32Array(count * 6), colors = new Float32Array(count * 6), index = []
      let v = 0
      for (const line of lines) {
        for (let i = 0; i < line.points.length; i++) {
          for (let side = 0; side < 2; side++) { colors[(v + side) * 3] = line.color.r; colors[(v + side) * 3 + 1] = line.color.g; colors[(v + side) * 3 + 2] = line.color.b }
          if (i < line.points.length - 1) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
          v += 2
        }
      }
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
      geometry.setIndex(index)
      ribbonMesh = new THREE.Mesh(geometry, l.trim); ribbonMesh.frustumCulled = false
      group.add(ribbonMesh)
    }
    // Buttons: small discs that lie flat on the cloth.
    let buttons = null
    const buttonAt = d.buttons && (l.trims || d.lapel) ? d.buttons : []
    if (buttonAt.length) {
      const material = new THREE.MeshStandardMaterial({ color: new THREE.Color(l.color).lerp(new THREE.Color('#1a1414'), .72), roughness: .35, metalness: .1 })
      buttons = new THREE.InstancedMesh(buttonGeometry, material, buttonAt.length)
      buttons.castShadow = true; buttons.frustumCulled = false
      group.add(buttons)
    }
    const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1)
    function update() {
      if (ribbonMesh) {
        const array = ribbonMesh.geometry.attributes.position.array
        let v = 0
        for (const line of lines) {
          const pts = line.points
          for (let i = 0; i < pts.length; i++) {
            const a = pts[Math.max(0, i - 1)] * 3, b = pts[Math.min(pts.length - 1, i + 1)] * 3, k = pts[i] * 3
            T.set(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2])
            outward(pts[i], Nv)
            S.crossVectors(Nv, T).normalize().multiplyScalar(line.half)
            P.set(pos[k], pos[k + 1], pos[k + 2]).addScaledVector(Nv, line.lift)
            array[v * 3] = P.x - S.x; array[v * 3 + 1] = P.y - S.y; array[v * 3 + 2] = P.z - S.z
            array[v * 3 + 3] = P.x + S.x; array[v * 3 + 4] = P.y + S.y; array[v * 3 + 5] = P.z + S.z
            v += 2
          }
        }
        ribbonMesh.geometry.attributes.position.needsUpdate = true
        ribbonMesh.geometry.computeVertexNormals()
      }
      if (buttons) {
        buttonAt.forEach((i, b) => {
          outward(i, Nv)
          P.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).addScaledVector(Nv, .35)
          buttons.setMatrixAt(b, matrix.compose(P, turn.setFromUnitVectors(up, Nv), one))
        })
        buttons.instanceMatrix.needsUpdate = true
      }
    }
    return {
      group, update,
      bias(units) { if (buttons) { buttons.material.polygonOffset = true; buttons.material.polygonOffsetUnits = units } },
      dispose() { ribbonMesh?.geometry.dispose(); buttons?.material.dispose() }
    }
  }
  function refreshExtras(l) {
    if (!l.cloth) return
    turntable.remove(l.extras.group); l.extras.dispose()
    l.extras = makeExtras(l); turntable.add(l.extras.group)
    biasLayers(); showExtras(l)
    if (l.started) l.extras.update()
    dirty = true
  }

  // ------------------------------------------------------- 2D pattern + fit
  const canvas = $('#drape-pattern'), ctx = canvas.getContext('2d'), VIEW = { w: 900, h: 420 }
  // handles: the dots that can be dragged. edges: the side-seam outline of the
  // first piece, where a double-click adds a point.
  let handles = [], edges = [], patternTool = 'edit'
  const edited = l => Object.values(l.adjust).some(Boolean) || l.points.length > 0 || SEAMS.some(([key]) => l[key] > 0)
  // How far each seam is really open, read from the cloth (a zipper or an armhole can stop it short).
  function openSeams(l) {
    const tube = l.cloth?.tubes[0], out = {}
    if (!tube || !['skirt', 'body'].includes(tube.name) || tube.piece === 'sector') return null
    const N = tube.rows[0].length, columns = { slit: 3 * N / 4, slitRight: N / 4, vent: 0 }, hem = tube.levels[tube.levels.length - 1]
    for (const [key] of SEAMS) { const split = tube.splits.find(sp => sp.column === columns[key]); out[key] = split ? tube.levels[split.from] - hem : 0 }
    return out
  }
  function drawPattern() {
    const l = layer()
    ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.clearRect(0, 0, VIEW.w, VIEW.h); handles = []; edges = []
    const seamList = $('#drape-seam-list')
    if (!l.cloth) { host.dataset.pieces = 0; host.dataset.handles = ''; seamList.hidden = true; return }
    const pieces = core.patternPieces(l.cloth, l.strain), body = state.body, sewing = patternTool === 'sew', open = openSeams(l)
    const W = VIEW.w, H = VIEW.h, pad = 26, gapX = pieces.length > 3 ? 20 : 34, label = 34
    // Collar and lapel are long and narrow: they stand upright, each in a slot wide enough for its label.
    const slim = pieces.filter(p => p.kind === 'outline'), SLOT = 104
    const wideOf = p => p.kind === 'outline' ? Math.min(p.width, p.height) : p.width, tallOf = p => p.kind === 'outline' ? Math.max(p.width, p.height) : p.height
    const total = pieces.reduce((sum, p) => sum + (p.kind === 'outline' ? 0 : p.width), 0), tall = Math.max(...pieces.map(tallOf))
    const scale = Math.min((W - pad * 2 - gapX * (pieces.length - 1) - SLOT * slim.length) / total, (H - pad - label - 8) / tall)
    const slot = p => p.kind === 'outline' ? Math.max(SLOT, wideOf(p) * scale) : p.width * scale
    const tint = [0, 0, 0], shade = s => { ramp(STRAIN_RAMP, s / .1, tint, 0); return `rgb(${tint.map(v => Math.round(v * 255)).join(',')})` }
    const showStrain = state.mode === 'strain', seamColor = state.seams ? SEAM_COLORS.side : null
    const handle = (id, x, y, axis, factor, more) => handles.push(Object.assign({ id, x, y, axis, factor, scale }, more))
    let x = (W - (pieces.reduce((sum, p) => sum + slot(p), 0) + gapX * (pieces.length - 1))) / 2
    ctx.lineJoin = 'round'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center'
    pieces.forEach((piece, index) => {
      const cx = x + slot(piece) / 2, top = pad, editable = !sewing && (index === 0 || piece.name === 'sleeve')
      ctx.save(); ctx.translate(cx, top)
      const outline = new Path2D(), bands = piece.bands, last = bands[bands.length - 1]
      if (piece.kind === 'outline') {
        // Collar and lapels: drawn from their outline; the first `sewn` points are the seam.
        const turned = piece.width > piece.height, pts = turned ? piece.points.map(([px, py]) => [py - piece.height / 2, px + piece.width / 2]) : piece.points
        pts.forEach(([px, py], i) => outline[i ? 'lineTo' : 'moveTo'](px * scale, py * scale))
        outline.closePath()
        ctx.fillStyle = showStrain ? shade(piece.strain) : '#fbf3e7'; ctx.fill(outline)
        if (state.seams) {
          ctx.strokeStyle = SEAM_COLORS.collar; ctx.lineWidth = 4; ctx.beginPath()
          pts.slice(0, piece.sewn).forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](px * scale, py * scale)); ctx.stroke()
        }
      } else if (piece.kind === 'sector') {
        const a0 = Math.PI / 2 - piece.angle / 2, a1 = Math.PI / 2 + piece.angle / 2, oy = -piece.r0 * Math.cos(piece.angle / 2) * scale
        const ring = (inner, outer) => { const p = new Path2D(); p.arc(0, oy, outer * scale, a0, a1); p.arc(0, oy, inner * scale, a1, a0, true); p.closePath(); return p }
        for (let r = 0; r < bands.length - 1; r++) {
          ctx.fillStyle = showStrain ? shade((bands[r].strain + bands[r + 1].strain) / 2) : '#fbf3e7'
          ctx.fill(ring(piece.r0 + bands[r].y, piece.r0 + bands[r + 1].y + .4))
        }
        outline.addPath(ring(piece.r0, piece.r1))
        if (editable) {
          handle('waist', cx, top + oy + piece.r0 * scale, 'y', 2 * piece.angle)
          handle('length', cx, top + oy + piece.r1 * scale, 'y', 1)
        }
      } else {
        const mid = -(Math.min(...bands.map(b => b.x0)) + Math.max(...bands.map(b => b.x1))) / 2
        for (let r = 0; r < bands.length - 1; r++) {
          const a = bands[r], b = bands[r + 1]
          ctx.fillStyle = showStrain ? shade((a.strain + b.strain) / 2) : '#fbf3e7'
          ctx.beginPath(); ctx.moveTo((a.x0 + mid) * scale, a.y * scale); ctx.lineTo((a.x1 + mid) * scale, a.y * scale)
          ctx.lineTo((b.x1 + mid) * scale, b.y * scale + .6); ctx.lineTo((b.x0 + mid) * scale, b.y * scale + .6); ctx.closePath(); ctx.fill()
        }
        bands.forEach((b, r) => outline[r ? 'lineTo' : 'moveTo']((b.x1 + mid) * scale, b.y * scale))
        for (let r = bands.length - 1; r >= 0; r--) outline.lineTo((bands[r].x0 + mid) * scale, bands[r].y * scale)
        outline.closePath()
        // Grain line down the middle of the piece.
        ctx.strokeStyle = '#a8917d'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(0, piece.height * scale * .12); ctx.lineTo(0, piece.height * scale * .88); ctx.stroke(); ctx.setLineDash([])
        if (seamColor) {
          // Edges that are sewn to each other carry the same colour here and in 3D.
          ctx.strokeStyle = piece.name === 'sleeve' ? SEAM_COLORS.underarm : seamColor; ctx.lineWidth = 4
          for (const edgeKey of ['x0', 'x1']) { ctx.beginPath(); bands.forEach((b, r) => ctx[r ? 'lineTo' : 'moveTo']((b[edgeKey] + mid) * scale, b.y * scale)); ctx.stroke() }
        }
        // The band nearest to a height on the body, and the point `cm` up an edge from the hem.
        const bandAt = level => bands.reduce((best, b) => Math.abs(b.level - level) < Math.abs(best.level - level) ? b : best)
        const upFromHem = (cm, edgeKey) => {
          const y = Math.max(bands[0].y, last.y - cm)
          for (let r = bands.length - 1; r > 0; r--) if (y >= bands[r - 1].y) { const f = (y - bands[r - 1].y) / (bands[r].y - bands[r - 1].y || 1); return [edgeKey ? (lerp(bands[r - 1][edgeKey], bands[r][edgeKey], f) + mid) * scale : 0, y * scale] }
          return [edgeKey ? (bands[0][edgeKey] + mid) * scale : 0, y * scale]
        }
        if (editable) {
          const at = (id, band, factor, more) => handle(id, cx + (band.x1 + mid) * scale, top + band.y * scale, 'x', factor, more)
          if (piece.name === 'sleeve') { at('cuff', last, 2); handle('sleeve', cx, top + last.y * scale, 'y', 1) }
          else {
            for (const key of ['chest', 'waist', 'hips']) {
              const level = body.L[key]
              if (level > bands[0].level + 1 || level < last.level + 3 || (key === 'chest' && l.cloth.top !== 'neck')) continue
              at(key, bandAt(level), 4)
            }
            at('hem', last, 4)
            handle('length', cx, top + last.y * scale, 'y', 1)
            // Points added by hand sit on the side seam at their own height.
            l.points.forEach((pt, i) => at('p' + i, bandAt(pt.level), 4, { point: i, axis: 'xy' }))
            edges.push({ cx, top, mid, scale, bands })
          }
        }
        if (sewing && open && piece.kind === 'panel' && index < 2) {
          // Seam markers: the front piece carries both side seams, the back piece the centre back seam.
          const marks = index === 0 ? [['slit', 'x1'], ['slitRight', 'x0']] : [['vent', null]]
          for (const [key, edgeKey] of marks) {
            const cm = drag2d?.id === key ? l[key] : open[key], [mx, my] = upFromHem(cm, edgeKey), [hx, hy] = upFromHem(0, edgeKey)
            if (!edgeKey) { ctx.strokeStyle = SEAM_COLORS.side; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, bands[0].y * scale); ctx.lineTo(mx, my); ctx.stroke() }
            if (cm > 0) {
              ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 3; ctx.setLineDash([6, 5]); ctx.beginPath()
              if (edgeKey) { ctx.moveTo(mx, my); for (const b of bands) if (b.y * scale > my) ctx.lineTo((b[edgeKey] + mid) * scale, b.y * scale) } else { ctx.moveTo(mx, my); ctx.lineTo(hx, hy) }
              ctx.stroke(); ctx.setLineDash([])
            }
            handle(key, cx + mx, top + my, 'y', -1, { seam: true })
          }
        }
      }
      ctx.strokeStyle = '#651c30'; ctx.lineWidth = 1.5; ctx.stroke(outline)
      ctx.restore()
      ctx.fillStyle = '#551627'
      ctx.fillText(`${PIECES[piece.name] || piece.name} × ${piece.count}`, cx, H - 20)
      ctx.fillStyle = '#806e5f'
      ctx.fillText(`${piece.width.toFixed(0)} × ${piece.height.toFixed(0)} cm`, cx, H - 5)
      x += slot(piece) + gapX
    })
    for (const h of handles) {
      ctx.beginPath()
      if (h.seam) { ctx.moveTo(h.x, h.y - 9); ctx.lineTo(h.x + 8, h.y); ctx.lineTo(h.x, h.y + 9); ctx.lineTo(h.x - 8, h.y); ctx.closePath() } else ctx.arc(h.x, h.y, h.point === undefined ? 6.5 : 5.5, 0, Math.PI * 2)
      ctx.fillStyle = h.id === drag2d?.id ? '#d07a1f' : h.seam ? '#c0392b' : h.point === undefined ? '#68182d' : '#2f7fa8'; ctx.fill()
      ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke()
    }
    host.dataset.pieces = pieces.length
    // Where the dots are, as fractions of the drawing (read by keyboard-free tests and tools).
    host.dataset.handles = handles.map(h => `${h.id}:${(h.x / VIEW.w).toFixed(3)},${(h.y / VIEW.h).toFixed(3)}`).join(' ')
    host.dataset.edge = edges.length ? (() => { const e = edges[0], b = e.bands[Math.round(e.bands.length * .45)]; return `${((e.cx + (b.x1 + e.mid) * e.scale) / VIEW.w).toFixed(3)},${((e.top + b.y * e.scale) / VIEW.h).toFixed(3)}` })() : ''
    seamList.hidden = !sewing || !open
    if (sewing && open) seamList.innerHTML = SEAMS.map(([key, title]) => `<span data-seam="${key}" data-open="${open[key].toFixed(0)}">${esc(title)} · ${open[key] > .5 ? esc(fill(text('拆开 {0} cm', 'open {0} cm'), open[key].toFixed(0))) : esc(text('已缝合', 'sewn'))}</span>`).join('')
  }
  // Dragging a dot changes the cut: girth at that level, hem width or length;
  // a point added by hand also moves up and down the seam; a seam marker
  // unpicks its seam from the hem.
  let drag2d = null
  const canvasPoint = event => { const box = canvas.getBoundingClientRect(); return [(event.clientX - box.left) * VIEW.w / box.width, (event.clientY - box.top) * VIEW.h / box.height] }
  const nearest = (x, y) => handles.map(h => [Math.hypot(h.x - x, h.y - y), h]).filter(([d]) => d < 18).sort((a, b) => a[0] - b[0])[0]?.[1]
  canvas.addEventListener('pointerdown', event => {
    const [x, y] = canvasPoint(event), h = nearest(x, y)
    if (!h) return
    const l = layer(), pt = l.points[h.point]
    drag2d = { id: h.id, axis: h.axis, point: pt, x, y, per: 1 / h.scale, factor: h.factor / h.scale, from: pt ? pt.delta : h.id === 'length' ? l.length : h.seam ? l[h.id] : l.adjust[h.id] || 0, level: pt?.level }
    canvas.setPointerCapture(event.pointerId); event.preventDefault(); drawPattern()
  })
  canvas.addEventListener('pointermove', event => {
    const [x, y] = canvasPoint(event)
    if (!drag2d) { canvas.style.cursor = nearest(x, y) ? 'grab' : ''; return }
    const l = layer(), d = drag2d, value = d.from + (d.axis === 'y' ? y - d.y : x - d.x) * d.factor
    if (d.point) {
      const tube = l.cloth.tubes.find(t => t.levels.length), hem = Math.min(...l.cloth.tubes.flatMap(t => t.levels))
      d.point.delta = Math.round(clamp(value, -LIMIT.girth, LIMIT.girth) * 2) / 2
      d.point.level = Math.round(clamp(d.level - (y - d.y) * d.per, hem + 1, tube.levels[0] - 1) * 2) / 2
    } else if (d.id === 'length') { const range = core.GARMENTS[l.kind].range; l.length = Math.round(clamp(value, range[0], range[1])); setSlider('drape-length', l.length) }
    else if (SEAMS.some(([key]) => key === d.id)) { l[d.id] = Math.round(clamp(value, 0, 80)); if (d.id === 'slit') setSlider('drape-slit', Math.min(60, l.slit)) }
    else { const limit = LIMIT[d.id] || LIMIT.girth; l.adjust[d.id] = Math.round(clamp(value, -limit, limit) * 2) / 2 }
    $('#drape-unedit').hidden = !edited(l)
    drawPattern(); recut()
  })
  const drop2d = () => { if (drag2d) { drag2d = null; drawPattern() } }
  canvas.addEventListener('pointerup', drop2d)
  canvas.addEventListener('pointercancel', drop2d)
  // A double-click on the side seam adds a point there; on a point, it takes the point away.
  canvas.addEventListener('dblclick', event => {
    const [x, y] = canvasPoint(event), l = layer(), h = nearest(x, y)
    if (patternTool !== 'edit' || !l.cloth) return
    if (h && h.point !== undefined) l.points.splice(h.point, 1)
    else if (!h) {
      const found = edges.map(e => {
        const py = (y - e.top) / e.scale, r = e.bands.findIndex((b, i) => i > 0 && py <= b.y && py >= e.bands[i - 1].y)
        if (r < 1) return null
        const a = e.bands[r - 1], b = e.bands[r], f = (py - a.y) / (b.y - a.y || 1)
        const near = Math.min(...['x0', 'x1'].map(k => Math.abs(x - e.cx - (lerp(a[k], b[k], f) + e.mid) * e.scale)))
        return near < 14 ? lerp(a.level, b.level, f) : null
      }).find(level => level !== null && level !== undefined)
      if (found === undefined || l.points.length >= 8) return
      l.points.push({ level: Math.round(found * 2) / 2, delta: 0 })
    } else return
    event.preventDefault()
    $('#drape-unedit').hidden = !edited(l)
    buildLayer(state.active)
  })
  for (const button of host.querySelectorAll('[data-pattern-tool]')) button.onclick = () => {
    patternTool = button.dataset.patternTool
    for (const other of host.querySelectorAll('[data-pattern-tool]')) { const on = other === button; other.classList.toggle('on', on); other.setAttribute('aria-pressed', on) }
    $('#drape-pattern-hint').textContent = HINTS[patternTool]
    host.dataset.patternTool = patternTool
    drawPattern()
  }

  function report() {
    const l = layer(), table = $('#drape-fit')
    const head = `<tr><th></th><th>${text('身体', 'Body')}</th><th>${text('成衣', 'Garment', 'Garment measurement')}</th><th>${text('松量', 'Ease')}</th><th></th></tr>`
    if (!l.cloth) { table.innerHTML = head; drawPattern(); return }
    const rows = core.fitReport(l.cloth, state.body, fabricOf(l), l.strain)
    const arrow = offset => (offset >= 0 ? '↑ ' : '↓ ') + Math.abs(offset).toFixed(1) + ' cm'
    const lengths = core.fitLengths(l.cloth, state.body).map(row => {
      const value = row.key === 'hem' ? `${MARKS[row.landmark]} ${arrow(row.offset)}` : row.key === 'sleeve' ? `${MARKS.wrist} ${arrow(-row.offset)}` : `${row.offset > 0 ? '+' : ''}${row.offset.toFixed(1)} cm`
      return `<tr data-length="${row.key}"><td>${LENGTHS[row.key]}</td><td colspan="4">${value}</td></tr>`
    })
    table.innerHTML = head + rows.map(r => `<tr data-verdict="${r.verdict}"><td>${LEVELS[r.level]}</td><td>${r.body.toFixed(1)}</td><td>${r.garment.toFixed(1)}</td><td>${r.ease > 0 ? '+' : ''}${r.ease.toFixed(1)}</td><td><i></i>${VERDICTS[r.verdict]}${r.stretch ? ` ${r.stretch.toFixed(1)} %` : ''}${r.measured > .3 ? ` <small>↔ ${r.measured.toFixed(1)} %</small>` : ''}</td></tr>`).join('') + lengths.join('')
    drawPattern()
  }

  // ----------------------------------------------------------------- driving
  function setRunning(on, settled = false) {
    state.running = on; state.settled = settled
    const button = $('#drape-play')
    button.textContent = on ? '⏸ ' + text('暂停', 'Pause') : '▶ ' + text('模拟', 'Simulate')
    button.classList.toggle('on', on); host.dataset.sim = on ? 'running' : 'paused'
    if (!on) { trimLayers(); paintMaps(); report() }
    $('#drape-status').textContent = on ? text('模拟中…', 'Simulating…') : settled ? text('已稳定', 'Settled') : text('已暂停', 'Paused')
  }
  // Anything that can move the cloth again starts the count to rest from zero.
  function stir() { state.frame = 0; for (const l of state.layers) l.calm = 0 }
  const resting = l => l.started && l.calm >= 30 && l.frame > 75 && below(l).every(resting)
  const wake = () => { stir(); if (!state.running) setRunning(true) }

  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(), plane = new THREE.Plane(), hit = new THREE.Vector3(), local = new THREE.Vector3()
  let drag = null
  const aim = event => {
    const box = renderer.domElement.getBoundingClientRect()
    pointer.set((event.clientX - box.left) / box.width * 2 - 1, -(event.clientY - box.top) / box.height * 2 + 1)
    ray.setFromCamera(pointer, camera)
  }
  renderer.domElement.addEventListener('pointerdown', event => {
    aim(event)
    const meshes = state.layers.filter(l => l.started).map(l => l.mesh)
    const found = state.mode !== 'mesh' ? ray.intersectObjects(meshes, false).find(h => h.object.userData.layer !== undefined) : null
    if (found) {
      // Take hold of the cloth particle nearest to the pointer.
      const l = state.layers[found.object.userData.layer], p = l.cloth.pos, at = turntable.worldToLocal(found.point.clone())
      let best = found.face.a, nearest = Infinity
      for (const i of [found.face.a, found.face.b, found.face.c]) {
        const d = (p[i * 3] - at.x) ** 2 + (p[i * 3 + 1] - at.y) ** 2 + (p[i * 3 + 2] - at.z) ** 2
        if (d < nearest && !l.cloth.pinned[i]) { nearest = d; best = i }
      }
      plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), found.point)
      drag = { sim: l.sim }
      l.sim.grab = { index: best, x: p[best * 3], y: p[best * 3 + 1], z: p[best * 3 + 2] }
      wake()
    } else drag = { x: event.clientX, y: event.clientY }
    renderer.domElement.setPointerCapture(event.pointerId)
  })
  renderer.domElement.addEventListener('pointermove', event => {
    if (!drag) return
    if (drag.sim) {
      aim(event)
      if (drag.sim.grab && ray.ray.intersectPlane(plane, hit)) { turntable.worldToLocal(local.copy(hit)); Object.assign(drag.sim.grab, { x: local.x, y: Math.max(1, local.y), z: local.z }) }
    } else {
      orbit.theta -= (event.clientX - drag.x) * .008
      orbit.phi = clamp(orbit.phi - (event.clientY - drag.y) * .006, .5, 1.75)
      drag.x = event.clientX; drag.y = event.clientY; placeCamera()
    }
  })
  const release = () => { if (drag?.sim) drag.sim.grab = null; drag = null }
  renderer.domElement.addEventListener('pointerup', release)
  renderer.domElement.addEventListener('pointercancel', release)
  const zoom = factor => { orbit.radius = clamp(orbit.radius * factor, 150, 900); placeCamera() }
  renderer.domElement.addEventListener('wheel', event => { if (event.ctrlKey || event.metaKey) { event.preventDefault(); zoom(event.deltaY > 0 ? 1.08 : .93) } }, { passive: false })

  // Poses blend over half a second; walking runs until it is switched off.
  function poseStep() {
    // Garments are put on in the A-pose: the avatar holds still until every layer is on.
    if ((state.blend || state.walking) && worn().some(l => !l.started || l.frame < 30)) return true
    if (state.blend) {
      const b = state.blend
      b.t = Math.min(1, b.t + 1 / 40)
      if (b.t <= 0) return true                       // a fresh garment gets a moment to fall first
      applyPose(core.blendPose(b.from, b.to, b.t * b.t * (3 - 2 * b.t)))
      if (b.t >= 1) state.blend = null
      return true
    }
    if (state.walking) { state.phase += 1 / 78; applyPose(core.walkPose(state.phase)); return true }
    return false
  }
  function poseTo(target) { state.blend = { from: state.pose, to: Object.assign({}, core.DEFAULT_POSE, target), t: 0 }; wake() }

  function tick() {
    state.loop = requestAnimationFrame(tick)
    if (!state.visible || document.hidden) return
    if (state.turntable && !drag) { turntable.rotation.y += .008; dirty = true }
    if (state.running) {
      // Where drawing takes most of a frame there is time for more steps in between.
      const started = performance.now(), stepped = new Set(), budget = Math.max(9, Math.min(30, (started - state.drawn) * .5))
      state.drawn = started
      // Cloth that is only settling is stepped up to three times per drawn
      // frame, as far as the time allows; anything the viewer is watching move
      // (a pull, wind, a pose, walking) keeps to real time.
      for (let round = 0, still = true; round < 3 && state.running; round++) {
        // Decided before the pose moves on: each pose is simulated exactly once.
        if (round && (!still || performance.now() - started > budget)) break
        const moving = poseStep(), quiet = still = !drag?.sim && !state.wind && !moving, single = worn().length === 1
        let waiting = false
        for (const l of state.layers) {
          if (!l.cloth) continue
          if (!l.started) {
            if (below(l).every(x => x.started && x.frame >= 30)) startLayer(l); else { waiting = true; continue }
          }
          // A layer that has come to rest on resting layers is left alone until something stirs.
          if (quiet && resting(l)) continue
          l.sim.passes = state.lite && single ? 1 : 2
          // Once it has fallen into place, cloth nobody is moving is calmed down.
          l.sim.calming = quiet && l.frame > 60 ? 3 : 1
          // Follow the shape of the layers underneath while they find their place.
          // While the avatar itself moves, the shape they had at rest is kept:
          // cloth swinging underneath would otherwise throw this layer about.
          if (l.slot && !moving && l.frame % 8 === 0 && !below(l).every(resting)) l.sim.setBody(state.body, shellFor(l))
          l.sim.step(1 / 60, 6)
          // At rest: no particle is getting anywhere, or the cloth as a whole is still while a few folds tremble.
          l.calm = quiet && (l.sim.drift < 6 || l.sim.motion < .5) ? l.calm + 1 : 0
          l.frame++; stepped.add(l)
        }
        // On a slow device a single garment gives up the second solver pass rather
        // than the frame rate. Layered outfits need both passes to lie still.
        if (!round) { if (performance.now() - started > 15) { if (++state.slow > 20) state.lite = true } else state.slow = Math.max(0, state.slow - 1) }
        state.frame++
        if (state.frame % 3 === 0) trimLayers()
        if (state.frame % 8 === 0 && (state.mode === 'strain' || state.mode === 'gap')) paintMaps()
        if (state.frame % 45 === 0 && state.mode === 'strain') drawPattern()
        // Stop once the cloth rests, or after 12 s on devices where it never
        // quite does, so the page does not keep the CPU busy.
        if (quiet && !waiting && (worn().every(resting) || state.frame > 720)) setRunning(false, true)
      }
      for (const l of stepped) {
        l.mesh.geometry.attributes.position.needsUpdate = true
        l.mesh.geometry.computeVertexNormals()
        if (l.extras.group.visible) l.extras.update()
      }
      dirty = true
    }
    if (dirty) { renderer.render(scene, camera); dirty = false }
  }

  // ---------------------------------------------------------------- controls
  const debounce = (fn, ms = 140) => { let timer; return () => { clearTimeout(timer); timer = setTimeout(fn, ms) } }
  const rebuildAll = () => { buildAvatar(); buildLayer(0) }
  const rebuildBody = debounce(rebuildAll)
  const recut = debounce(() => buildLayer(state.active), 110)
  const restyle = debounce(() => swapFabric(layer()))
  const show = (id, value, unit = 'cm') => { const out = host.querySelector(`output[for="${id}"]`); if (out) out.textContent = value + (unit ? ' ' + unit : '') }
  const setSlider = (id, value, unit) => { const input = $('#' + id); input.value = value; show(id, +input.value, unit) }
  const field = id => $('#' + id).closest('label')

  function syncBody() { for (const [key] of BODY_FIELDS) setSlider('drape-body-' + key, state.spec[key]) }
  // Shows the controls that make sense for the active layer and fills them in.
  function syncGarment() {
    const l = layer(), slot = SLOTS[state.active], kind = $('#drape-kind')
    $('#drape-layers').innerHTML = state.layers.map((x, i) => `<button type="button" role="tab" data-layer="${SLOTS[i].id}" aria-selected="${i === state.active}" class="${i === state.active ? 'on' : ''}"><small>${SLOT_NAMES[i]}</small>${x.kind ? name(core.GARMENTS[x.kind]) : '—'}</button>`).join('')
    kind.innerHTML = `<option value="">${text('无', 'None')}</option>` + slot.kinds.map(k => `<option value="${k}">${esc(name(core.GARMENTS[k]))}</option>`).join('')
    kind.value = l.kind
    $('#drape-design').hidden = !l.kind
    if (l.kind) {
      const spec = core.GARMENTS[l.kind], length = $('#drape-length'), outer = ['jacket', 'coat'].includes(l.kind), top = ['bodice', 'dress'].includes(l.kind)
      length.min = spec.range[0]; length.max = spec.range[1]
      $('#drape-size').value = l.size
      setSlider('drape-ease', l.ease); setSlider('drape-length', l.length); setSlider('drape-flare', Math.round(l.flare * 100), '%')
      setSlider('drape-slit', Math.min(60, l.slit)); setSlider('drape-buttons', l.buttons, '')
      $('#drape-neck').value = l.neck; $('#drape-front').value = l.front; $('#drape-trims').checked = l.trims
      field('drape-flare').hidden = !['aline', 'dress', 'trousers', 'coat'].includes(l.kind)
      field('drape-slit').hidden = !['aline', 'pencil', 'bodice', 'dress', 'jacket', 'coat'].includes(l.kind)
      field('drape-neck').hidden = !top
      field('drape-front').hidden = field('drape-buttons').hidden = !outer
      field('drape-trims').hidden = outer
      $('#drape-unedit').hidden = !edited(l)
    }
    host.dataset.garment = l.kind || 'none'
    syncFabric()
  }
  function syncFabric() {
    const l = layer()
    setSlider('drape-gsm', l.fabric.gsm, 'g/m²'); setSlider('drape-bend', Math.round(l.fabric.bend * 100), '%'); setSlider('drape-stretch', l.fabric.stretch, '%')
    host.querySelectorAll('[data-fabric]').forEach(b => b.classList.toggle('on', b.dataset.fabric === l.fabricKey))
    $('#drape-color').value = l.color
    host.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('on', b.dataset.color === l.color))
    $('#drape-print').value = l.print.type; $('#drape-print-color').value = l.print.color; setSlider('drape-print-size', l.print.size)
    $('#drape-print-options').hidden = l.print.type === 'solid'
    $('#drape-print-color-field').hidden = l.print.type === 'image'
    $('#drape-print-file').hidden = l.print.type !== 'image'
  }
  function setColor(color) { layer().color = color; syncFabric(); paintMaterial(layer()); refreshExtras(layer()) }
  function drawWays() {
    $('#drape-ways').innerHTML = state.colorways.map((way, i) => `<button type="button" data-way="${i}" style="--color:${way.color}"><i></i>${esc(name(core.FABRICS[way.fabricKey]))}<span data-remove="${i}" role="button" aria-label="×">×</span></button>`).join('')
  }
  function useScan() {
    const profile = scan?.state?.profile
    if (!profile) return false
    const m = profile.measurements, value = k => m[k]?.valueCm
    const full = core.completeBody({ height: profile.heightCm, chest: value('chest'), underbust: value('underbust'), waist: value('waist'), hips: value('hips'), shoulder: value('shoulderToShoulder') })
    state.spec = { height: full.height, chest: full.chest, underbust: full.underbust, waist: full.waist, hips: full.hips, shoulder: full.shoulder }
    const preset = $('#drape-preset'); preset.querySelector('[value=scan]').hidden = false; preset.value = 'scan'
    syncBody(); rebuildAll()
    return true
  }

  host.querySelectorAll('[data-drape-tab]').forEach(tab => tab.onclick = () => {
    host.querySelectorAll('[data-drape-tab]').forEach(t => { const on = t === tab; t.classList.toggle('on', on); t.setAttribute('aria-selected', on) })
    host.querySelectorAll('[data-drape-pane]').forEach(pane => { pane.hidden = pane.dataset.drapePane !== tab.dataset.drapeTab })
    // Style, fabric and colour belong to one layer of the outfit; the chips choose which.
    $('#drape-layers').hidden = ['avatar', 'view'].includes(tab.dataset.drapeTab)
  })
  $('#drape-preset').onchange = event => {
    if (event.target.value === 'scan') { useScan(); return }
    const i = +event.target.value
    if (!PRESETS[i]) return
    state.spec = Object.assign({}, PRESETS[i]); syncBody(); rebuildAll()
  }
  for (const [key] of BODY_FIELDS) $('#drape-body-' + key).oninput = event => {
    state.spec[key] = +event.target.value; show(event.target.id, +event.target.value)
    const preset = $('#drape-preset'); preset.querySelector('[value=custom]').hidden = false; preset.value = 'custom'
    rebuildBody()
  }
  $('#drape-pose').onchange = event => { state.poseKey = event.target.value; if (!state.walking) poseTo(core.POSES[state.poseKey]) }
  $('#drape-walk').onclick = event => {
    state.walking = !state.walking; event.currentTarget.classList.toggle('on', state.walking); host.dataset.walking = state.walking
    if (state.walking) { state.phase = 0; poseTo(core.walkPose(0)) } else poseTo(core.POSES[state.poseKey])
  }
  $('#drape-use-scan').onclick = useScan
  $('#drape-layers').onclick = event => {
    const tab = event.target.closest('[data-layer]')
    if (!tab) return
    state.active = SLOTS.findIndex(s => s.id === tab.dataset.layer)
    syncGarment(); report()
  }
  $('#drape-kind').onchange = event => {
    const kind = event.target.value, old = layer()
    // A new style starts from its own defaults and keeps the cloth and colour.
    const next = newLayer(state.active, kind)
    Object.assign(next, { fabricKey: old.fabricKey, fabric: old.fabric, color: old.color, print: old.print, material: old.material, trim: old.trim, mesh: old.mesh, extras: old.extras, cloth: old.cloth })
    state.layers[state.active] = next
    syncGarment(); buildLayer(state.active)
  }
  const design = (id, apply, unit) => { $('#' + id).oninput = event => { apply(layer(), event.target); if (event.target.type === 'range') show(id, +event.target.value, unit); recut() } }
  $('#drape-size').onchange = event => { layer().size = event.target.value; buildLayer(state.active) }
  design('drape-ease', (l, input) => { l.ease = +input.value })
  design('drape-length', (l, input) => { l.length = +input.value })
  design('drape-flare', (l, input) => { l.flare = input.value / 100 }, '%')
  design('drape-slit', (l, input) => { l.slit = +input.value; $('#drape-unedit').hidden = !edited(l) })
  design('drape-buttons', (l, input) => { l.buttons = +input.value }, '')
  $('#drape-neck').onchange = event => { layer().neck = event.target.value; buildLayer(state.active) }
  $('#drape-front').onchange = event => { layer().front = event.target.value; buildLayer(state.active) }
  $('#drape-trims').onchange = event => { layer().trims = event.target.checked; refreshExtras(layer()) }
  $('#drape-unedit').onclick = () => { const l = layer(); l.adjust = {}; l.points = []; for (const [key] of SEAMS) l[key] = 0; setSlider('drape-slit', 0); $('#drape-unedit').hidden = true; buildLayer(state.active) }
  host.querySelectorAll('[data-fabric]').forEach(button => button.onclick = () => {
    const l = layer()
    l.fabricKey = button.dataset.fabric; l.fabric = Object.assign({}, core.FABRICS[l.fabricKey])
    syncFabric(); swapFabric(l)
  })
  $('#drape-gsm').oninput = event => { layer().fabric.gsm = +event.target.value; show('drape-gsm', +event.target.value, 'g/m²'); restyle() }
  $('#drape-bend').oninput = event => { layer().fabric.bend = event.target.value / 100; show('drape-bend', +event.target.value, '%'); restyle() }
  $('#drape-stretch').oninput = event => { layer().fabric.stretch = +event.target.value; show('drape-stretch', +event.target.value, '%'); restyle() }
  $('#drape-color').oninput = event => setColor(event.target.value)
  host.querySelectorAll('[data-color]').forEach(button => button.onclick = () => setColor(button.dataset.color))
  $('#drape-print').onchange = event => { layer().print.type = event.target.value; syncFabric(); paintMaterial(layer()) }
  $('#drape-print-color').oninput = event => { layer().print.color = event.target.value; paintMaterial(layer()) }
  $('#drape-print-size').oninput = event => { layer().print.size = +event.target.value; show('drape-print-size', +event.target.value); paintMaterial(layer()) }
  // The picture is decoded in this tab and drawn onto the cloth; it is never sent anywhere.
  $('#drape-print-image').onchange = async event => {
    const file = event.target.files[0], l = layer()
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 20e6) return
    const url = URL.createObjectURL(file), image = new Image()
    image.src = url
    try { await image.decode(); l.print.image = image; paintMaterial(l); host.dataset.printImage = '1' } catch { l.print.image = null } finally { URL.revokeObjectURL(url) }
  }
  $('#drape-save-way').onclick = () => {
    const l = layer()
    if (state.colorways.some(w => w.color === l.color && w.fabricKey === l.fabricKey && w.print.type === l.print.type)) return
    state.colorways.push({ color: l.color, fabricKey: l.fabricKey, fabric: Object.assign({}, l.fabric), print: Object.assign({}, l.print) })
    if (state.colorways.length > 6) state.colorways.shift()
    drawWays()
  }
  $('#drape-ways').onclick = event => {
    const remove = event.target.closest('[data-remove]'), way = event.target.closest('[data-way]')
    if (remove) { state.colorways.splice(+remove.dataset.remove, 1); drawWays(); return }
    if (!way) return
    const chosen = state.colorways[+way.dataset.way], l = layer()
    Object.assign(l, { fabricKey: chosen.fabricKey, fabric: Object.assign({}, chosen.fabric), color: chosen.color, print: Object.assign({}, chosen.print) })
    syncFabric(); swapFabric(l); refreshExtras(l)
  }
  host.querySelectorAll('[data-mode]').forEach(button => button.onclick = () => {
    state.mode = button.dataset.mode
    host.querySelectorAll('[data-mode]').forEach(b => { const on = b === button; b.classList.toggle('on', on); b.setAttribute('aria-checked', on) })
    state.layers.forEach(paintMaterial); paintLegend(); paintMaps(); drawPattern()
  })
  $('#drape-avatar').onchange = event => { state.avatar = event.target.checked; avatarMesh.visible = state.avatar; dirty = true }
  $('#drape-seams').onchange = event => { state.seams = event.target.checked; host.dataset.seams = state.seams; state.layers.forEach(refreshExtras); drawPattern() }
  $('#drape-self').onchange = event => { state.selfCollide = event.target.checked; for (const l of state.layers) if (l.sim) l.sim.selfCollide = state.selfCollide; wake() }
  $('#drape-play').onclick = () => { stir(); setRunning(!state.running) }
  $('#drape-reset').onclick = () => buildLayer(0)
  host.querySelectorAll('[data-drape-view]').forEach(button => button.onclick = () => { turntable.rotation.y = 0; orbit.theta = +button.dataset.drapeView; orbit.phi = 1.42; placeCamera() })
  $('#drape-zoom-in').onclick = () => zoom(.85)
  $('#drape-zoom-out').onclick = () => zoom(1.18)
  $('#drape-turn').onclick = event => { state.turntable = !state.turntable; event.currentTarget.classList.toggle('on', state.turntable) }
  $('#drape-wind').onclick = event => {
    state.wind = !state.wind; event.currentTarget.classList.toggle('on', state.wind)
    for (const l of state.layers) if (l.sim) l.sim.wind = state.wind ? 260 : 0
    wake()
  }
  const download = (blob, file) => {
    const url = URL.createObjectURL(blob), a = document.createElement('a')
    a.href = url; a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  // The snapshot is rendered at twice the screen resolution.
  $('#drape-shot').onclick = () => {
    const ratio = renderer.getPixelRatio()
    renderer.setPixelRatio(Math.min(4, ratio * 2)); renderer.render(scene, camera)
    renderer.domElement.toBlob(blob => { if (blob) download(blob, 'haute-couture-3d.png') }, 'image/png')
    renderer.setPixelRatio(ratio); dirty = true
  }
  $('#drape-obj').onclick = () => {
    const meshes = worn().map(l => ({ name: 'garment-' + l.kind, positions: l.cloth.pos, indices: l.cloth.tris }))
    if (state.avatar) meshes.push(...core.bodyMeshes(state.body).map(m => ({ name: 'avatar-' + m.name, positions: m.positions, indices: m.indices })))
    download(new Blob([core.exportOBJ(meshes)], { type: 'text/plain' }), `haute-couture-${worn().map(l => l.kind).join('-') || 'avatar'}.obj`)
  }

  new ResizeObserver(resize).observe(stage)
  new IntersectionObserver(entries => { state.visible = entries[0].isIntersecting; dirty = true }).observe(stage)
  resize(); buildAvatar(); syncGarment(); paintLegend(); buildLayer(0); tick()

  return {
    state, useScan,
    // Offers the photo measurements once the scan has produced a profile.
    offerScan() { $('#drape-use-scan').hidden = !scan?.state?.profile },
    dispose() { cancelAnimationFrame(state.loop); pmrem.dispose(); renderer.dispose() }
  }
}
