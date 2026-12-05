import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TOILET_APRON } from '../constants'
import { footprintFrame } from '../footprint'
import LayoutView from './LayoutView'

const COLORS = {
  earth: 0x948162,
  yard: 0xb6a182,
  garden: 0x71894c,
  fence: 0x655a46,
  wall: 0xdcc7a6,
  roof: 0x765349,
  paving: 0xbab3a3,
  window: 0x3e5754,
  glass: 0x8daea0,
}

function solid(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.88 })
}

function mesh(parent, geometry, material, x, y, z) {
  const item = new THREE.Mesh(geometry, material)
  item.position.set(x, y, z)
  item.castShadow = true
  item.receiveShadow = true
  parent.add(item)
  return item
}

function block(parent, material, w, h, d, x, y, z) {
  return mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z)
}

function ground(parent, ring, color, y = 0) {
  const shape = new THREE.Shape()
  ring.forEach(([x, z], i) => { if (i) shape.lineTo(x, z); else shape.moveTo(x, z) })
  shape.closePath()
  const item = mesh(parent, new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({
    color, side: THREE.DoubleSide, roughness: 1,
  }), 0, y, 0)
  item.rotation.x = Math.PI / 2
  item.castShadow = false
  return item
}

function lineBlock(parent, material, pointA, pointB, width, tall, y) {
  const [ax, az] = pointA
  const [bx, bz] = pointB
  const dx = bx - ax, dz = bz - az
  const line = block(parent, material, Math.hypot(dx, dz), tall, width, (ax + bx) / 2, y, (az + bz) / 2)
  line.rotation.y = -Math.atan2(dz, dx)
}

function timberSection(scene, at, from, to, material, geometry, rotation, length) {
  const count = Math.ceil((to - from) * length / .20)
  if (count < 1) return
  const plankWidth = (to - from) * length / count
  const planks = new THREE.InstancedMesh(geometry, material, count)
  const plank = new THREE.Object3D()
  plank.rotation.y = rotation
  const color = new THREE.Color()
  for (let i = 0; i < count; i += 1) {
    const [x, z] = at(from + (to - from) * (i + .5) / count)
    const height = 1.68 + (i % 5) * .012
    plank.scale.set(plankWidth * .939, height, .09)
    plank.position.set(x, height / 2 + .025, z)
    plank.updateMatrix()
    planks.setMatrixAt(i, plank.matrix)
    planks.setColorAt(i, color.set(0xa27650).multiplyScalar(.76 + ((i * 13) % 17) / 46))
  }
  planks.castShadow = true
  planks.receiveShadow = true
  scene.add(planks)
}

function yardFence(scene, boundary, gates) {
  const timber = solid(0xffffff)
  const plank = new THREE.BoxGeometry()
  const posts = solid(COLORS.fence)
  const steel = solid(0x2f5746)
  const trim = solid(0x2b3a32)
  const handle = solid(0xbda26c)
  for (const [index, start] of boundary.entries()) {
    const end = boundary[(index + 1) % boundary.length]
    const dx = end[0] - start[0], dz = end[1] - start[1]
    const length = Math.hypot(dx, dz)
    const at = (t) => [start[0] + dx * t, start[1] + dz * t]
    const project = ([x, z]) => ((x - start[0]) * dx + (z - start[1]) * dz) / (length * length)
    const openings = gates.filter(({ edge }) => edge.includes(index + 1) && edge.includes((index + 1) % boundary.length + 1))
      .map((gate) => ({ ...gate, from: project(gate.start), to: project(gate.end) }))
      .sort((a, b) => a.from - b.from)
    let cursor = 0
    for (const { from, to, kind, clearance } of openings) {
      timberSection(scene, at, cursor, from, timber, plank, -Math.atan2(dz, dx), length)
      const leafCount = kind === 'vehicle' ? 2 : 1
      const leaf = (to - from) / leafCount
      const gap = .035 / length
      for (let i = 0; i < leafCount; i += 1) {
        const a = at(from + leaf * i + gap)
        const b = at(from + leaf * (i + 1) - gap)
        lineBlock(scene, steel, a, b, .10, 1.62, .88)
        lineBlock(scene, trim, a, b, .134, .062, 1.67)
        lineBlock(scene, trim, a, b, .134, .057, .10)
      }
      if (kind === 'pedestrian') lineBlock(scene, handle, at(to - leaf * .28), at(to - leaf * .13), .16, .065, .94)
      for (const position of [from, to]) {
        const [x, z] = at(position)
        block(scene, trim, .15, 1.87, .15, x, .935, z)
      }
      ground(scene, clearance, kind === 'vehicle' ? 0xc0b5a2 : 0xcaba95, .012)
      cursor = to
    }
    timberSection(scene, at, cursor, 1, timber, plank, -Math.atan2(dz, dx), length)
    block(scene, posts, .17, 1.83, .17, start[0], .915, start[1])
  }
}

function roof(scene, material, x, z, width, depth, height, rise) {
  const profile = new THREE.Shape()
  profile.moveTo(-width / 2, 0)
  profile.lineTo(width / 2, 0)
  profile.lineTo(0, rise)
  profile.closePath()
  mesh(scene, new THREE.ExtrudeGeometry(profile, {depth, bevelEnabled: false}), material, x, height, z - depth / 2)
}

function tree(scene, x, z, height) {
  mesh(scene, new THREE.CylinderGeometry(0.08, 0.13, height * 0.52, 8), solid(0x746046),
    x, height * 0.26, z)
  const crown = mesh(scene, new THREE.IcosahedronGeometry(height * 0.31, 1), solid(0x586e46),
    x, height * 0.78, z)
  crown.scale.y = 1.35
}

function drawObject(scene, object) {
  const xValues = object.polygon.map(([x]) => x), zValues = object.polygon.map(([, z]) => z)
  const minX = Math.min(...xValues), maxX = Math.max(...xValues)
  const minZ = Math.min(...zValues), maxZ = Math.max(...zValues)
  const w = maxX - minX, d = maxZ - minZ
  const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2
  if (object.type === 'house' || object.type === 'garage') {
    const garage = object.type === 'garage'
    const h = garage ? 2.65 : 3.3
    const trim = solid(COLORS.window)
    block(scene, solid(garage ? 0xb4ad98 : COLORS.wall), w, h, d, x, h / 2, z)
    roof(scene, solid(garage ? 0x58645c : COLORS.roof), x, z, w, d, h, garage ? 0.65 : Math.min(2.5, w * 0.24))
    block(scene, trim, w * (garage ? 0.69 : 0.15), h * 0.69, 0.05, x, h * 0.345, maxZ + 0.02)
    if (!garage) {
      for (const direction of [-1, 1]) {
        block(scene, trim, w * 0.16, h * 0.32, 0.05, x + direction * w * 0.27, h * 0.60, maxZ + 0.02)
        block(scene, trim, 0.05, h * 0.31, d * 0.22, maxX + 0.02, h * 0.60, z + direction * d * 0.24)
      }
    }
  } else if (object.type === 'ger') {
    const radius = Math.min(object.width, object.length) / 2
    mesh(scene, new THREE.CylinderGeometry(radius, radius, 1.55, 28), solid(0xe1dcc8), x, 0.775, z)
    mesh(scene, new THREE.ConeGeometry(radius, 1.15, 28), solid(0xd0c3a8), x, 2.125, z)
    block(scene, solid(COLORS.roof), Math.min(radius * .38, .85), 1.26, .12, x, 0.63, z + radius - .015)
  } else if (object.type === 'toilet') {
    const wall = solid(0x9e714e)
    const trim = solid(0x6c5039)
    const profile = new THREE.Shape()
    profile.moveTo(0, 0)
    profile.lineTo(d, 0)
    profile.lineTo(d, 2.1)
    profile.lineTo(0, 2.4)
    profile.closePath()
    const cabin = mesh(scene, new THREE.ExtrudeGeometry(profile, { depth: w, bevelEnabled: false }),
      wall, maxX, .045, minZ)
    cabin.rotation.y = -Math.PI / 2
    block(scene, solid(0xc0b5a2), w + 2 * TOILET_APRON, .07, d + 2 * TOILET_APRON, x, .035, z)
    for (let offset = .18; offset < w; offset += .18) {
      block(scene, trim, .017, 2.38, .018, minX + offset, 1.23, minZ)
    }
    const door = Math.min(.78, w * .66)
    block(scene, solid(0xba8e62), door, 1.86, .064, x, .99, minZ - .038)
    block(scene, trim, .085, .054, .07, x + door * .33, 1, minZ - .08)
    block(scene, trim, Math.min(.4, w * .8), .2, .04, x, 2.1, minZ - .02)
    const cap = block(scene, solid(0x686a60), w + .19, .12, d + .23, x, 2.34, z)
    cap.rotation.x = Math.atan2(.3, d)
    const pipe = solid(0x65655b)
    mesh(scene, new THREE.CylinderGeometry(.10, .10, 2.4, 10), pipe, x, 1.2, maxZ + .17)
    mesh(scene, new THREE.CylinderGeometry(.13, .13, .045, 10), pipe, x, 2.41, maxZ + .17)
  } else if (object.type === 'greenhouse') {
    const profile = new THREE.Shape()
    profile.moveTo(-w / 2, 0)
    profile.absellipse(0, 0, w / 2, Math.min(w * .55, 2.5), Math.PI, 0, true)
    profile.closePath()
    const frame = new THREE.MeshStandardMaterial({color: COLORS.glass, roughness: 0.35, transparent: true, opacity: 0.78})
    mesh(scene, new THREE.ExtrudeGeometry(profile, {depth: d, bevelEnabled: false}), frame, x, .04, minZ)
    ground(scene, object.polygon, COLORS.paving, .015)
  } else if (object.type === 'green') {
    ground(scene, object.polygon, COLORS.garden, 0.025)
    if (w >= 3 && d >= 3) {
      const dirt = solid(0x8b7759)
      for (let i = 1; i <= 4; i += 1) {
        block(scene, dirt, w * 0.12, 0.16, d * 0.67, minX + w * i / 5, 0.09, z)
      }
      tree(scene, x, minZ + d * 0.14, Math.min(3, w / 2))
    }
  } else {
    ground(scene, object.polygon, COLORS.paving, 0.025)
    const cw = Math.min(1.9, w * 0.74), cd = Math.min(4.4, d * 0.84)
    block(scene, solid(0x667b78), cw, .5, cd, x, .45, z)
    block(scene, solid(COLORS.window), cw * .88, .47, cd * .52, x, .9, z)
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      const wheel = mesh(scene, new THREE.CylinderGeometry(.31, .31, .2, 14), solid(0x3e423e),
        x + dx * cw / 2, .31, z + dz * cd * .32)
      wheel.rotation.z = Math.PI / 2
    }
  }
}

export default function PlotScene({ boundary, objects, streetSide, gate, gates, showStreet }) {
  const host = useRef(null)
  const controlsRef = useRef(null)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    const element = host.current
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    } catch {
      let mounted = true
      queueMicrotask(() => { if (mounted) setUnavailable(true) })
      return () => { mounted = false }
    }
    const x = boundary.map(([a]) => a), z = boundary.map(([, b]) => b)
    const minX = Math.min(...x), maxX = Math.max(...x)
    const minZ = Math.min(...z), maxZ = Math.max(...z)
    const span = Math.max(maxX - minX, maxZ - minZ)
    const center = new THREE.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0xefeee6)
    const camera = new THREE.OrthographicCamera(-span, span, span, -span, .1, span * 14)
    let [eyeX, eyeZ] = { top: [.78, -1.04], bottom: [.78, 1.04], left: [-1.04, .78], right: [1.04, .78] }[streetSide]
    const opening = gates.find(({ kind }) => kind === 'vehicle')
    if (opening) {
      const dx = opening.start[0] - opening.clearance[3][0]
      const dz = opening.start[1] - opening.clearance[3][1]
      const depth = Math.hypot(dx, dz)
      eyeX = (1.04 * dx + .62 * dz) / depth
      eyeZ = (1.04 * dz - .62 * dx) / depth
    }
    camera.position.copy(center).add(new THREE.Vector3(span * eyeX, span * .95, span * eyeZ))
    camera.lookAt(center)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.domElement.setAttribute('aria-label', 'Хашааны эргүүлж харах 3D загвар')
    element.appendChild(renderer.domElement)

    scene.add(new THREE.HemisphereLight(0xfffaf0, 0x8a9078, 2.05))
    const sun = new THREE.DirectionalLight(0xffeee0, 2.25)
    sun.position.copy(center).add(new THREE.Vector3(-span * .55, span, -span * .38))
    sun.target.position.copy(center)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.camera.left = -span
    sun.shadow.camera.right = span
    sun.shadow.camera.top = span
    sun.shadow.camera.bottom = -span
    sun.shadow.camera.far = span * 4
    sun.shadow.normalBias = .045
    scene.add(sun, sun.target)
    const base = solid(0xe9e6dc)
    block(scene, base, span * 6, .1, span * 6, center.x, -.38, center.z).castShadow = false
    ground(scene, boundary, COLORS.earth, -.27)
    ground(scene, boundary, COLORS.yard)
    for (const [i, point] of boundary.entries()) {
      lineBlock(scene, solid(COLORS.earth), point, boundary[(i + 1) % boundary.length], .14, .27, -.135)
    }
    if (showStreet) {
      const asphalt = solid(0xb4a487)
      if (streetSide === 'top' || streetSide === 'bottom') {
        block(scene, asphalt, maxX - minX + 14, .045, 3.5, center.x, -.28,
          streetSide === 'top' ? minZ - 2.6 : maxZ + 2.6)
      } else {
        block(scene, asphalt, 3.5, .045, maxZ - minZ + 14,
          streetSide === 'left' ? minX - 2.6 : maxX + 2.6, -.28, center.z)
      }
    }
    yardFence(scene, boundary, gates)
    if (gate?.point) {
      const [px, pz] = gate.point
      mesh(scene, new THREE.SphereGeometry(.22, 12, 8), solid(0xa45135), px, 1.96, pz)
    }
    for (const object of objects.filter((item) => item.placed && item.polygon)) {
      const { cx, cy, angle, points } = footprintFrame(object)
      const group = new THREE.Group()
      group.position.set(cx, 0, cy)
      group.rotation.y = -angle
      scene.add(group)
      drawObject(group, { ...object, polygon: points })
    }

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.copy(center)
    controls.enablePan = false
    controls.minZoom = 0.55
    controls.maxZoom = 2.7
    controls.maxPolarAngle = Math.PI / 2.15
    controls.update()
    controls.saveState()
    const render = () => renderer.render(scene, camera)
    const resize = () => {
      const aspect = element.clientWidth / Math.max(element.clientHeight, 1)
      camera.updateMatrixWorld()
      const projected = boundary.map(([x, z]) => new THREE.Vector3(x, 0, z).applyMatrix4(camera.matrixWorldInverse))
      const halfWidth = Math.max(...projected.map(({ x }) => Math.abs(x)))
      const halfHeight = Math.max(...projected.map(({ y }) => Math.abs(y)))
      const padding = Math.max(5, span * .07) + (showStreet ? 2 : 0)
      const extent = Math.max(halfHeight + padding, (halfWidth + padding) / aspect)
      camera.left = -extent * aspect
      camera.right = extent * aspect
      camera.top = extent
      camera.bottom = -extent
      camera.updateProjectionMatrix()
      renderer.setSize(element.clientWidth, element.clientHeight)
      render()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    controls.addEventListener('change', render)
    controlsRef.current = controls
    resize()
    return () => {
      controlsRef.current = null
      observer.disconnect()
      controls.dispose()
      scene.traverse((object) => {
        object.geometry?.dispose()
        object.material?.dispose()
      })
      sun.shadow.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [boundary, objects, streetSide, gate, gates, showStreet])

  if (unavailable) return <div className="scene-fallback">
    <LayoutView boundary={boundary} objects={objects} streetSide={streetSide} gate={gate} gates={gates} showStreet={showStreet} />
    <p className="hint">Энэ браузер дээр 2D зураг харуулж байна.</p>
  </div>
  return <div className="scene-shell">
    <div className="scene-canvas" ref={host} />
    <div className="scene-controls">
      <span>Чирж эргүүлнэ · Гүйлгэж томруулна</span>
      <button type="button" onClick={() => controlsRef.current?.reset()}>Анхны харагдац</button>
    </div>
  </div>
}
