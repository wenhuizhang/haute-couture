// Colour atelier in 3D: the key colour and its companions, each worn as a
// draped dress on its own figure. The dress is simulated once in the browser
// and shared by all figures; only the colour differs.
// The host element carries the colours in data-colors (hex values separated
// by spaces) and announces changes with a "colors" event. Turning is driven
// by spin.js through "turn" events, like every other picture of the site.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { clothMaterial, bumpTexture } from './drape-studio.js'

const FABRIC = 'silk', FOV = 22, ROOM = 64      // cm of width each figure gets at least

export function mountColorStage(host) {
  const core = globalThis.DrapeCore
  if (!core || host.dataset.stage) return null
  let renderer
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) } catch { host.dataset.stage = 'unavailable'; return null }
  host.dataset.stage = 'draping'
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.domElement.setAttribute('aria-hidden', 'true')
  host.prepend(renderer.domElement)

  const scene = new THREE.Scene()
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture
  scene.environmentIntensity = .55
  scene.add(new THREE.HemisphereLight(0xfff6ea, 0x8a7378, .9))
  const key = new THREE.DirectionalLight(0xffffff, 2.3)
  key.position.set(110, 260, 190); key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.bias = -.0005; key.shadow.normalBias = .7; key.shadow.radius = 5
  scene.add(key)
  const rim = new THREE.DirectionalLight(0xffe2d2, .8); rim.position.set(-160, 140, -200); scene.add(rim)
  // Only the shadows of the floor are drawn, so the figures stand on the page itself.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1200, 500), new THREE.ShadowMaterial({ opacity: .2 }))
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor)
  const camera = new THREE.PerspectiveCamera(FOV, 1, 20, 4000)

  // One body and one dress, shared by every figure.
  const body = core.makeBody(core.DEFAULT_BODY), fabric = core.FABRICS[FABRIC]
  const parts = core.bodyMeshes(body)
  const positions = new Float32Array(parts.reduce((sum, part) => sum + part.positions.length, 0)), indices = new Uint32Array(parts.reduce((sum, part) => sum + part.indices.length, 0))
  let v = 0, t = 0
  for (const part of parts) {
    positions.set(part.positions, v)
    for (let i = 0; i < part.indices.length; i++) indices[t + i] = part.indices[i] + v / 3
    v += part.positions.length; t += part.indices.length
  }
  const figure = new THREE.BufferGeometry()
  figure.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  figure.setIndex(new THREE.BufferAttribute(indices, 1)); figure.computeVertexNormals()
  const skin = new THREE.MeshStandardMaterial({ color: 0xcdb7a4, roughness: .7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2, envMapIntensity: .6 })
  const cloth = core.buildGarment(body, { kind: 'dress' }), sim = core.createSim(cloth, body, fabric)
  const dress = new THREE.BufferGeometry()
  dress.setAttribute('position', new THREE.BufferAttribute(cloth.pos, 3))
  dress.setAttribute('uv', new THREE.BufferAttribute(cloth.uv, 2))
  dress.setAttribute('cut', new THREE.BufferAttribute(cloth.cut, 1))
  dress.setAttribute('under', new THREE.BufferAttribute(new Float32Array(cloth.n).fill(-1), 1))
  dress.setIndex(new THREE.BufferAttribute(cloth.tris, 1)); dress.computeVertexNormals()
  const weave = bumpTexture(FABRIC)

  const figures = []
  let angle = 0, dirty = true, queued = false, frames = 0, calm = 0, draping = true
  const white = new THREE.Color('#ffffff')
  function paint() {
    const colors = (host.dataset.colors || '').split(' ').filter(value => /^#[0-9a-f]{6}$/i.test(value))
    while (figures.length < colors.length) {
      const group = new THREE.Group(), material = clothMaterial()
      Object.assign(material, { bumpMap: weave, bumpScale: 1.2 + fabric.thickness * 14, roughness: fabric.rough, sheen: fabric.sheen, sheenRoughness: .45 })
      const person = new THREE.Mesh(figure, skin), gown = new THREE.Mesh(dress, material)
      for (const mesh of [person, gown]) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh) }
      scene.add(group); figures.push({ group, material })
    }
    figures.forEach((item, i) => {
      item.group.visible = i < colors.length
      if (!item.group.visible) return
      item.material.color.set(colors[i]); item.material.sheenColor.set(colors[i]).lerp(white, .55)
    })
    host.dataset.figures = colors.length
    place()
  }
  // Every figure stands in the middle of its own share of the width, so the
  // captions underneath (one column each) line up with them.
  function place() {
    const count = figures.filter(item => item.group.visible).length || 1, half = Math.tan(FOV * Math.PI / 360)
    const tall = body.H * 1.14, wide = Math.max(tall * camera.aspect, ROOM * count), distance = wide / camera.aspect / 2 / half
    camera.position.set(0, body.H * .5 + distance * .05, distance); camera.lookAt(0, body.H * .49, 0)
    const reach = wide / 2 + 40
    Object.assign(key.shadow.camera, { left: -reach, right: reach, top: 215, bottom: -20, near: 50, far: 900 }); key.shadow.camera.updateProjectionMatrix()
    figures.forEach((item, i) => {
      const x = (i - (count - 1) / 2) * wide / count
      item.group.position.x = x
      // Each figure faces the camera rather than straight ahead, then turns from there.
      item.group.rotation.y = Math.atan2(x, distance) + angle * Math.PI / 180
    })
    dirty = true; request()
  }
  function resize() {
    const width = Math.max(240, host.clientWidth), height = Math.round(Math.max(230, Math.min(460, width * .44)))
    renderer.setSize(width, height); camera.aspect = width / height; camera.updateProjectionMatrix(); place()
  }
  function frame() {
    queued = false
    if (draping) {
      // The dress falls into place in view, a few steps per frame.
      const started = performance.now()
      while (draping && performance.now() - started < 10) {
        sim.calming = frames > 60 ? 3 : 1
        sim.step(1 / 60, 6); frames++
        calm = sim.drift < 6 || sim.motion < .5 ? calm + 1 : 0
        if ((calm >= 30 && frames > 75) || frames > 420) draping = false
      }
      dress.attributes.position.needsUpdate = true; dress.computeVertexNormals(); dirty = true
      if (!draping) host.dataset.stage = 'ready'
    }
    if (dirty) { renderer.render(scene, camera); dirty = false }
    if (draping) request()
  }
  function request() { if (!queued) { queued = true; requestAnimationFrame(frame) } }

  host.addEventListener('colors', paint)
  host.addEventListener('turn', event => { angle = event.detail.angle; host.dataset.angle = Math.round(angle); place() })
  new ResizeObserver(resize).observe(host)
  paint(); resize()
  return { host, get angle() { return angle } }
}
