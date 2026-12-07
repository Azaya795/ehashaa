import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TOILET_APRON } from '../constants'
import { footprintFrame } from '../footprint'
import LayoutView from './LayoutView'

const COLORS = {
  earth: 0x655342,
  yard: 0x819750,
  garden: 0x79984b,
  fence: 0x5b493a,
  wall: 0xede5d5,
  roof: 0x3e4946,
  paving: 0xb1b2a7,
  window: 0x243d41,
  glass: 0xa6cec1,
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
  for (const [dx, dy, dz, color] of [[0, .81, 0, 0x557b40], [-.15, .72, .04, 0x70894b], [.14, .77, -.09, 0x668949]]) {
    const crown = mesh(scene, new THREE.IcosahedronGeometry(height * .25, 1), solid(color),
      x + dx * height, height * dy, z + dz * height)
    crown.scale.y = 1.24
  }
}

function car(scene, x, z, width, length, color) {
  const cw = Math.min(1.9, width * .78), cd = Math.min(4.4, length * .87)
  const body = new THREE.MeshStandardMaterial({ color, roughness: .38, metalness: .17 })
  block(scene, body, cw, .48, cd, x, .46, z)
  block(scene, solid(COLORS.window), cw * .89, .45, cd * .52, x, .85, z + cd * .04)
  block(scene, body, cw * .83, .08, cd * .34, x, 1.1, z + cd * .06)
  const rubber = solid(0x303736)
  const wheelGeometry = new THREE.CylinderGeometry(.31, .31, .21, 14)
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
    const wheel = mesh(scene, wheelGeometry, rubber, x + dx * cw / 2, .31, z + dz * cd * .32)
    wheel.rotation.z = Math.PI / 2
  }
  for (const dx of [-1, 1]) block(scene, solid(0xffe9ac), cw * .20, .09, .045,
    x + dx * cw * .33, .58, z - cd / 2 - .015)
}

function drawHoop(scene, x, z) {
  const steel = solid(0x287e59), rimMaterial = solid(0xc85036)
  const frame = solid(0xcedcd1)
  const glass = new THREE.MeshStandardMaterial({ color: 0xb8d9d7, transparent: true, opacity: .31,
    roughness: .22, depthWrite: false })
  const boardZ = z + .87, boardY = 3.16, boardW = 1.66, boardH = .93
  const bar = (from, to, radius) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to)
    const direction = b.clone().sub(a)
    const center = a.lerp(b, .5)
    const support = mesh(scene, new THREE.CylinderGeometry(radius, radius, direction.length(), 8), steel,
      center.x, center.y, center.z)
    support.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
  }
  block(scene, solid(0xc5c2b7), .60, .12, .63, x, .10, z)
  block(scene, steel, .13, 2.83, .13, x, 1.50, z)
  block(scene, steel, .12, .12, 1.16, x, 2.77, z + .43)
  bar([x, 2.36, z], [x, 2.77, boardZ], .039)
  for (const side of [-1, 1]) {
    bar([x, 2.76, z + .20], [x + .72 * side, boardY + .30, boardZ], .027)
    block(scene, frame, .032, boardH, .044, x + side * boardW / 2, boardY, boardZ)
    block(scene, frame, boardW, .028, .044, x, boardY + side * boardH / 2, boardZ)
    block(scene, frame, .017, .29, .018, x + side * .23, 3.04, boardZ + .03)
    block(scene, frame, .46, .017, .018, x, 3.04 + side * .145, boardZ + .03)
  }
  block(scene, glass, boardW, boardH, .022, x, boardY, boardZ).castShadow = false
  const rimY = 2.98, rimZ = boardZ + .25
  block(scene, rimMaterial, .16, .08, .14, x, rimY, boardZ + .05)
  const rim = mesh(scene, new THREE.TorusGeometry(.205, .023, 10, 30), rimMaterial, x, rimY, rimZ)
  rim.rotation.x = Math.PI / 2
  const net = []
  for (let i = 0; i < 10; i += 1) {
    const angle = i * Math.PI / 5
    for (const twist of [-.30, .30]) {
      net.push(new THREE.Vector3(x + Math.cos(angle) * .20, rimY - .02, rimZ + Math.sin(angle) * .20),
        new THREE.Vector3(x + Math.cos(angle + twist) * .12, rimY - .33, rimZ + Math.sin(angle + twist) * .12))
    }
  }
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(net), new THREE.LineBasicMaterial({ color: 0xf0eee5 })))
}

function court(scene, ring, x, z, w, d) {
  ground(scene, ring, 0x537e9c, .04)
  drawHoop(scene, x, z - d * .41)
  const paint = solid(0xf7f6ed)
  for (const sign of [-1, 1]) {
    block(scene, paint, w * .9, .014, .055, x, .047, z + sign * d * .45)
    block(scene, paint, .055, .014, d * .9, x + sign * w * .45, .047, z)
  }
  const key = mesh(scene, new THREE.RingGeometry(w * .19, w * .19 + .055, 36, 1, 0, Math.PI), paint,
    x, .056, z - d * .22)
  key.rotation.x = Math.PI / 2
}

function playArea(scene, ring, x, z, w, d) {
  ground(scene, ring, 0xd7b184, .045)
  const wood = solid(0xb27d49)
  const slide = solid(0x3b8075)
  const height = Math.min(d * .28, 1.5)
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) block(scene, wood, .09, height + .42, .09,
      x + side * w * .16, (height + .42) / 2, z - d * .2 + end * d * .1)
    block(scene, wood, .065, .095, d * .22, x + side * w * .16, height + .4, z - d * .2)
  }
  block(scene, wood, w * .32, .12, d * .2, x, height, z - d * .2)
  const run = d * .44
  const ramp = block(scene, slide, w * .22, .08, Math.hypot(run, height), x, height / 2 + .045, z - d * .1 + run / 2)
  ramp.rotation.x = Math.atan2(height, run)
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
      const cedar = solid(0xb08053)
      block(scene, cedar, w * .27, h, .04, x, h / 2, maxZ + .017)
      block(scene, trim, w * .134, h * .69, .07, x, h * .345, maxZ + .045)
      block(scene, solid(COLORS.paving), w * .26, .10, .36, x, .07, maxZ + .19)
      for (const direction of [-1, 1]) {
        const frontX = x + direction * w * .28
        block(scene, trim, w * .21, h * .42, .05, frontX, h * .55, maxZ + .029)
        block(scene, cedar, .045, h * .42, .034, frontX, h * .55, maxZ + .064)
        block(scene, trim, 0.05, h * 0.31, d * 0.22, maxX + 0.02, h * 0.60, z + direction * d * 0.24)
      }
    }
  } else if (object.type === 'ger') {
    const radius = Math.min(object.width, object.length) / 2
    mesh(scene, new THREE.CylinderGeometry(radius, radius, 1.55, 28), solid(0xe1dcc8), x, 0.775, z)
    mesh(scene, new THREE.ConeGeometry(radius, 1.15, 28), solid(0xd0c3a8), x, 2.125, z)
    mesh(scene, new THREE.CylinderGeometry(radius * .16, radius * .20, .10, 20), solid(0xb08652), x, 2.65, z)
    block(scene, solid(0xa77146), Math.min(radius * .38, .85), 1.26, .12, x, 0.63, z + radius - .015)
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
    const ribs = new THREE.EdgesGeometry(new THREE.ShapeGeometry(profile, 18))
    const trim = new THREE.LineBasicMaterial({ color: 0xf0f4e8 })
    for (let i = 0; i <= 6; i += 1) {
      const rib = new THREE.LineSegments(ribs, trim)
      rib.position.set(x, .05, minZ + d * i / 6)
      scene.add(rib)
    }
  } else if (object.type === 'green') {
    ground(scene, object.polygon, COLORS.garden, 0.025)
    if (w >= 4 && d >= 4) {
      const stone = solid(0xd9d9c9)
      const count = Math.min(24, Math.floor(d / .78))
      for (let i = 1; i < count; i += 1) block(scene, stone, .82, .055, .42,
        x + Math.sin(i * .28) * w * .10, .05, minZ + d * i / count)
      for (const [fx, fz, h] of [[.2, .2, 2.7], [.77, .24, 3.05], [.79, .78, 2.3]]) {
        tree(scene, minX + w * fx, minZ + d * fz, Math.min(h, w * .52, d * .55))
      }
    }
  } else if (object.type === 'garden') {
    ground(scene, object.polygon, 0xa68962, .03)
    const soil = solid(0x573f31), leaves = solid(0x668f3e)
    const rows = Math.max(1, Math.min(12, Math.floor(w / .72)))
    const plants = Math.min(24, Math.floor(d / .52))
    const seedlings = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(Math.min(.17, w * .27 / rows), 0),
      leaves, rows * plants)
    const matrix = new THREE.Matrix4()
    for (let i = 0; i < rows; i += 1) {
      const rowX = minX + w * (i + .5) / rows
      block(scene, soil, w * .69 / rows, .17, d * .86, rowX, .11, z)
      for (let j = 1; j <= plants; j += 1) {
        matrix.makeTranslation(rowX, .26, minZ + d * (.09 + .82 * j / (plants + 1)))
        seedlings.setMatrixAt(i * plants + j - 1, matrix)
      }
    }
    seedlings.castShadow = true
    seedlings.receiveShadow = true
    scene.add(seedlings)
  } else if (object.type === 'basketball') {
    court(scene, object.polygon, x, z, w, d)
  } else if (object.type === 'playground') {
    playArea(scene, object.polygon, x, z, w, d)
  } else if (object.type === 'waste') {
    ground(scene, object.polygon, COLORS.paving, .025)
    for (const [i, color] of [0x426f88, 0x619060, 0xa7874a].entries()) {
      const binX = minX + w * (i + .5) / 3
      block(scene, solid(color), w * .24, .60, d * .50, binX, .34, z)
      block(scene, solid(0x303a36), w * .27, .08, d * .55, binX, .67, z)
    }
  } else if (object.type === 'tank') {
    ground(scene, object.polygon, COLORS.paving, .03)
    const radius = Math.max(.18, (Math.min(w, d) - .7) / 2)
    mesh(scene, new THREE.CylinderGeometry(radius, radius, 1.2, 24), solid(0x4a8c86), x, .64, z)
    mesh(scene, new THREE.CylinderGeometry(radius * .35, radius * .35, .085, 16), solid(0x33463f), x, 1.29, z)
  } else if (object.type === 'well') {
    ground(scene, object.polygon, COLORS.paving, .03)
    const radius = Math.min(w, d) * .36
    mesh(scene, new THREE.CylinderGeometry(radius, radius, .7, 20), solid(0x9a9a92), x, .38, z)
    mesh(scene, new THREE.CylinderGeometry(radius * .8, radius * .8, .03, 20), solid(0x3f7fb0), x, .745, z)
  } else if (object.type === 'parking') {
    ground(scene, object.polygon, COLORS.paving, 0.025)
    const count = object.vehicles ?? 1
    const paint = solid(0xe9e4d5)
    const colors = [0xe5e6df, 0x446964, 0x596776, 0x8a5648]
    for (let i = 0; i < count; i += 1) {
      if (i) block(scene, paint, .05, .015, d * .95, minX + w * i / count, .039, z)
      car(scene, minX + w * (i + .5) / count, z, w / count, d, colors[i % colors.length])
    }
  }
}

export default function PlotScene({ boundary, objects, streetSide, gate, gates, showStreet, terrain, redLine }) {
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
    scene.background = new THREE.Color(0xe8e8db)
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

    scene.add(new THREE.HemisphereLight(0xfffaf0, 0x7b896c, 1.62))
    const sun = new THREE.DirectionalLight(0xffeee0, 2.4)
    sun.position.copy(center).add(new THREE.Vector3(-span * .55, span, -span * .38))
    sun.target.position.copy(center)
    sun.castShadow = true
    sun.shadow.mapSize.set(1536, 1536)
    sun.shadow.camera.left = -span
    sun.shadow.camera.right = span
    sun.shadow.camera.top = span
    sun.shadow.camera.bottom = -span
    sun.shadow.camera.far = span * 4
    sun.shadow.normalBias = .045
    scene.add(sun, sun.target)
    const grade = (terrain?.grade_pct ?? 0) / 100
    const bearing = (terrain?.downhill_deg ?? 0) * Math.PI / 180
    const sx = terrain?.downhill_deg == null ? 0 : -grade * Math.sin(bearing)
    const sz = terrain?.downhill_deg == null ? 0 : -grade * Math.cos(bearing)
    const groundHeight = (x, z) => sx * (x - center.x) + sz * (z - center.z)
    const site = new THREE.Group()
    site.matrixAutoUpdate = false
    site.matrix.set(1, 0, 0, 0, sx, 1, sz, -sx * center.x - sz * center.z, 0, 0, 1, 0, 0, 0, 0, 1)
    scene.add(site)
    const base = solid(0xe3e0d1)
    block(scene, base, span * 6, .1, span * 6, center.x, -(.5 + span * grade * .75), center.z).castShadow = false
    ground(site, boundary, COLORS.earth, -.35)
    ground(site, boundary, COLORS.yard)
    for (const [i, point] of boundary.entries()) {
      lineBlock(site, solid(COLORS.earth), point, boundary[(i + 1) % boundary.length], .14, .35, -.175)
    }
    if (showStreet) {
      const asphalt = solid(0x696b65)
      if (streetSide === 'top' || streetSide === 'bottom') {
        block(scene, asphalt, maxX - minX + 14, .045, 3.5, center.x, -.28,
          streetSide === 'top' ? minZ - 2.6 : maxZ + 2.6)
      } else {
        block(scene, asphalt, 3.5, .045, maxZ - minZ + 14,
          streetSide === 'left' ? minX - 2.6 : maxX + 2.6, -.28, center.z)
      }
    }
    yardFence(site, boundary, gates)
    if (redLine) {
      lineBlock(site, solid(0xbb3837), redLine[0], redLine[1], .13, .075, .08)
    }
    const pedestrian = gates.find(({ kind }) => kind === 'pedestrian')
    if (pedestrian) {
      const [start, end, innerEnd, innerStart] = pedestrian.clearance
      const x = (start[0] + end[0]) / 2, z = (start[1] + end[1]) / 2
      const dx = (innerStart[0] + innerEnd[0]) / 2 - x, dz = (innerStart[1] + innerEnd[1]) / 2 - z
      const stone = solid(0xdfdbcd)
      for (const t of [.22, .55, .88]) {
        const step = block(site, stone, .76, .038, .31, x + dx * t, .038, z + dz * t)
        step.rotation.y = Math.atan2(dx, dz)
      }
    }
    if (gate?.point) {
      const [px, pz] = gate.point
      mesh(site, new THREE.SphereGeometry(.22, 12, 8), solid(0xa45135), px, 1.96, pz)
    }
    for (const object of objects.filter((item) => item.placed && item.polygon)) {
      if (object.drive) ground(site, object.drive, COLORS.paving, .019)
      const { cx, cy, angle, points, width, length } = footprintFrame(object)
      const group = new THREE.Group()
      group.rotation.y = -angle
      const onGround = ['green', 'garden', 'playground', 'basketball', 'parking', 'waste'].includes(object.type)
      const heights = object.polygon.map(([x, z]) => groundHeight(x, z))
      const elevation = Math.max(...heights)
      group.position.set(cx, onGround ? 0 : elevation, cy)
      if (onGround) site.add(group)
      else {
        scene.add(group)
        const footing = elevation - Math.min(...heights)
        if (footing > .04) block(group, solid(0xa39c8b), width, footing + .04, length, 0, -footing / 2, 0)
      }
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
      const projected = [...boundary, ...(redLine ?? [])].map(([x, z]) =>
        new THREE.Vector3(x, groundHeight(x, z), z).applyMatrix4(camera.matrixWorldInverse))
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
  }, [boundary, objects, streetSide, gate, gates, showStreet, terrain, redLine])

  if (unavailable) return <div className="scene-fallback">
    <LayoutView boundary={boundary} objects={objects} streetSide={streetSide} gate={gate} gates={gates}
      showStreet={showStreet} terrain={terrain} redLine={redLine} />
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
