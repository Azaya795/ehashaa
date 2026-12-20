import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TOILET_APRON, TYPE_INFO } from '../constants'
import { footprintFrame, footprintSummary } from '../footprint'
import { polygonGap } from '../geo'
import LayoutView from './LayoutView'

// Backdrop colours follow the page theme; everything on the plot stays the same.
const BACKDROP = {
  dark: { sky: 0x26303f, floor: 0x2e3a4c, gridMajor: 0x5d6f8a, gridMinor: 0x4b5a72 },
  light: { sky: 0xe7edf3, floor: 0xdfe6ee, gridMajor: 0xb4c0ce, gridMinor: 0xc9d2dd },
}
const currentTheme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'

const COLORS = {
  earth: 0x4b3c30,
  yard: 0x6c9a5b,
  garden: 0x7aa865,
  fence: 0x8f4a1f,
  plank: 0xd8772b,
  wall: 0xf4f3ef,
  roof: 0x2f5ca8,
  garageWall: 0xe8e6e0,
  garageRoof: 0x6c7787,
  paving: 0xb9bcc0,
  asphalt: 0x8d96a4,
  window: 0x243d41,
  glass: 0xa6cec1,
  setback: 0xff4747,
  dimension: 0x9fd8ea,
}

// Minimum gaps from the norms, shown as labelled measurements in the scene.
const NORM_PAIRS = [
  ['well', 'toilet', 25, 'Худаг–Жорлон'],
  ['house', 'garage', 6, 'Сууц–Гараж'],
  ['house', 'toilet', 8, 'Сууц–Жорлон'],
  ['ger', 'toilet', 8, 'Гэр–Жорлон'],
]
const NORM_RINGS = { well: [25, 0x7cc4dc, ['toilet']], toilet: [8, 0xe2b84c, ['house', 'ger']] }
const meters = new Intl.NumberFormat('mn-MN', { maximumFractionDigits: 1 })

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
    planks.setColorAt(i, color.set(COLORS.plank).multiplyScalar(.80 + ((i * 13) % 17) / 60))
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
    block(scene, solid(garage ? COLORS.garageWall : COLORS.wall), w, h, d, x, h / 2, z)
    roof(scene, solid(garage ? COLORS.garageRoof : COLORS.roof), x, z, w, d, h, garage ? 0.65 : Math.min(2.5, w * 0.24))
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

// Short flat dashes along a closed ring (the red "buildable" limit reads clearly from every angle).
function dashedRing(parent, ring, material, y, dash = .75, gap = .45, width = .16) {
  const geometry = new THREE.BoxGeometry()
  const pieces = []
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length]
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length
    for (let t = 0; t < length; t += dash + gap) {
      const end = Math.min(length, t + dash)
      pieces.push({ x: a[0] + ux * (t + end) / 2, z: a[1] + uz * (t + end) / 2, length: end - t, angle: -Math.atan2(uz, ux) })
    }
  }
  const dashes = new THREE.InstancedMesh(geometry, material, pieces.length)
  const piece = new THREE.Object3D()
  pieces.forEach(({ x, z, length, angle }, i) => {
    piece.position.set(x, y, z)
    piece.rotation.y = angle
    piece.scale.set(length, .035, width)
    piece.updateMatrix()
    dashes.setMatrixAt(i, piece.matrix)
  })
  parent.add(dashes)
}

function dashedLine(parent, points, color, y, dashSize = .55, gapSize = .4) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points.map(([x, z]) => new THREE.Vector3(x, y, z)))
  const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({ color, dashSize, gapSize, transparent: true, opacity: .9 }))
  line.computeLineDistances()
  parent.add(line)
}

function normRing(parent, x, z, radius, color) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius - .07, radius + .07, 180),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .75, side: THREE.DoubleSide, depthWrite: false }))
  ring.rotation.x = -Math.PI / 2
  ring.position.set(x, .08, z)
  parent.add(ring)
}

function street(scene, side, center, minX, maxX, minZ, maxZ) {
  const width = 7
  const horizontal = side === 'top' || side === 'bottom'
  const along = (horizontal ? maxX - minX : maxZ - minZ) + 60
  const offset = 1.6 + width / 2
  const x = horizontal ? center.x : side === 'left' ? minX - offset : maxX + offset
  const z = horizontal ? (side === 'top' ? minZ - offset : maxZ + offset) : center.z
  block(scene, solid(COLORS.asphalt), horizontal ? along : width, .06, horizontal ? width : along, x, -.27, z).castShadow = false
  const paint = solid(0xf1f3f5)
  for (let t = -along / 2 + 1; t < along / 2; t += 3.2) {
    block(scene, paint, horizontal ? 1.6 : .16, .02, horizontal ? .16 : 1.6,
      horizontal ? x + t : x, -.23, horizontal ? z : z + t).castShadow = false
  }
}

function frontageEdge(boundary, gates, streetSide, [cx, cz]) {
  const n = boundary.length
  const opening = gates.find(({ kind }) => kind === 'vehicle') ?? gates[0]
  if (opening) {
    const index = boundary.findIndex((_, i) => opening.edge.includes(i + 1) && opening.edge.includes((i + 1) % n + 1))
    if (index >= 0) return index
  }
  const [wx, wz] = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] }[streetSide] ?? [0, 1]
  let best = 0, bestScore = -Infinity
  boundary.forEach(([ax, az], i) => {
    const [bx, bz] = boundary[(i + 1) % n]
    const score = ((ax + bx) / 2 - cx) * wx + ((az + bz) / 2 - cz) * wz
    if (score > bestScore) { best = i; bestScore = score }
  })
  return best
}

export default function PlotScene({ boundary, objects, streetSide, gate, gates, showStreet, terrain, redLine,
  zones = null, neighbors = [], theme = null }) {
  const host = useRef(null)
  const overlay = useRef(null)
  const tip = useRef(null)
  const controlsRef = useRef(null)
  const [unavailable, setUnavailable] = useState(false)
  const [showLabels, setShowLabels] = useState(true)

  useEffect(() => {
    const element = host.current
    const card = tip.current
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
    scene.background = new THREE.Color()
    scene.fog = new THREE.Fog(0, span * 5, span * 11)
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

    scene.add(new THREE.HemisphereLight(0xf3f6ff, 0x3a4658, 1.75))
    const sun = new THREE.DirectionalLight(0xfff4e6, 2.3)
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

    // dark drafting floor with a 2 m grid, as in a planning tool
    const floorY = -(.32 + span * grade * .75)
    const floor = block(scene, solid(0), span * 12, .1, span * 12, center.x, floorY - .05, center.z)
    floor.castShadow = false
    const cells = Math.round(span * 12 / 2)
    let grid = null
    const paintBackdrop = () => {
      const colors = BACKDROP[theme ?? currentTheme()]
      scene.background.setHex(colors.sky)
      scene.fog.color.setHex(colors.sky)
      floor.material.color.setHex(colors.floor)
      if (grid) {
        scene.remove(grid)
        grid.geometry.dispose()
        grid.material.dispose()
      }
      grid = new THREE.GridHelper(cells * 2, cells, colors.gridMajor, colors.gridMinor)
      grid.position.set(center.x, floorY + .03, center.z)
      scene.add(grid)
    }
    paintBackdrop()

    ground(site, boundary, COLORS.earth, -.35)
    ground(site, boundary, COLORS.yard)
    for (const [i, point] of boundary.entries()) {
      lineBlock(site, solid(COLORS.earth), point, boundary[(i + 1) % boundary.length], .14, .35, -.175)
    }
    if (showStreet) street(scene, streetSide, center, minX, maxX, minZ, maxZ)
    const glassBox = new THREE.MeshStandardMaterial({ color: 0xc9d4e4, transparent: true, opacity: .16, depthWrite: false, roughness: .3 })
    for (const points of neighbors) {
      const shape = new THREE.Shape()
      points.forEach(([px, pz], i) => { if (i) shape.lineTo(px, -pz); else shape.moveTo(px, -pz) })
      const volume = mesh(scene, new THREE.ExtrudeGeometry(shape, { depth: 3.2, bevelEnabled: false }), glassBox, 0, -.3, 0)
      volume.rotation.x = -Math.PI / 2
      volume.castShadow = false
    }
    yardFence(site, boundary, gates)

    // the limit buildings must stay inside: setbacks from the fence and the street (red dashes)
    const setbackMaterial = new THREE.MeshBasicMaterial({ color: COLORS.setback })
    for (const ring of zones?.house ?? []) dashedRing(site, ring, setbackMaterial, .07)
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
    const pickable = []
    const placed = objects.filter((item) => item.placed && item.polygon)
    for (const object of placed) {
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
      group.userData.info = {
        title: TYPE_INFO[object.type]?.label ?? object.type,
        detail: footprintSummary(object) + (object.vehicles ? ` · ${object.vehicles} машин` : ''),
      }
      pickable.push(group)
    }

    // labels: plot size, norm distances; projected onto an HTML layer every frame
    const labels = []
    const layer = overlay.current
    const addLabel = (text, [px, pz], height, tone = '') => {
      const el = document.createElement('span')
      el.className = `scene-pill${tone ? ` ${tone}` : ''}`
      el.textContent = text
      layer.appendChild(el)
      labels.push({ el, position: new THREE.Vector3(px, groundHeight(px, pz) + height, pz) })
    }
    const centroid = [boundary.reduce((s, [bx]) => s + bx, 0) / boundary.length,
      boundary.reduce((s, [, bz]) => s + bz, 0) / boundary.length]
    const front = frontageEdge(boundary, gates, streetSide, centroid)
    for (const [index, name] of [[front, 'Өргөн'], [(front - 1 + boundary.length) % boundary.length, 'Урт']]) {
      const a = boundary[index], b = boundary[(index + 1) % boundary.length]
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      let nx = -(b[1] - a[1]) / length, nz = (b[0] - a[0]) / length
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2
      if ((mx - centroid[0]) * nx + (mz - centroid[1]) * nz < 0) { nx = -nx; nz = -nz }
      const out = (point, d) => [point[0] + nx * d, point[1] + nz * d]
      dashedLine(site, [out(a, 1.1), out(b, 1.1)], COLORS.dimension, .05)
      addLabel(`${name}: ${meters.format(length)} м`, out([mx, mz], 2.6), .2)
    }
    const firstOf = (type) => placed.filter((item) => item.type === type)
    for (const [typeA, typeB, minimum, name] of NORM_PAIRS) {
      let gap = null
      for (const a of firstOf(typeA)) for (const b of firstOf(typeB)) {
        const candidate = polygonGap(a.polygon, b.polygon)
        if (!gap || candidate.distance < gap.distance) gap = candidate
      }
      if (!gap) continue
      dashedLine(site, [gap.from, gap.to], 0xd9eef5, .12, .4, .3)
      addLabel(`${name}: ${meters.format(gap.distance)}м (≥${minimum}м)`,
        [(gap.from[0] + gap.to[0]) / 2, (gap.from[1] + gap.to[1]) / 2], 1.3, gap.distance + .05 >= minimum ? 'ok' : 'bad')
    }
    for (const [type, [radius, color, partners]] of Object.entries(NORM_RINGS)) {
      if (!placed.some((item) => partners.includes(item.type))) continue
      for (const object of firstOf(type)) {
        const { cx, cy, width, length } = footprintFrame(object)
        normRing(site, cx, cy, radius + Math.min(width, length) / 2, color)
      }
    }

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.copy(center)
    controls.enablePan = false
    controls.minZoom = 0.55
    controls.maxZoom = 2.7
    controls.maxPolarAngle = Math.PI / 2.15
    controls.update()
    controls.saveState()
    const placeLabels = () => {
      const w = element.clientWidth, h = element.clientHeight
      for (const { el, position } of labels) {
        const p = position.clone().project(camera)
        el.style.transform = `translate(${(p.x + 1) / 2 * w}px, ${(1 - p.y) / 2 * h}px) translate(-50%, -50%)`
      }
    }
    const render = () => {
      renderer.render(scene, camera)
      placeLabels()
    }
    const resize = () => {
      const aspect = element.clientWidth / Math.max(element.clientHeight, 1)
      camera.updateMatrixWorld()
      const projected = [...boundary, ...(redLine ?? [])].map(([x, z]) =>
        new THREE.Vector3(x, groundHeight(x, z), z).applyMatrix4(camera.matrixWorldInverse))
      const halfWidth = Math.max(...projected.map(({ x }) => Math.abs(x)))
      const halfHeight = Math.max(...projected.map(({ y }) => Math.abs(y)))
      const padding = Math.max(5, span * .07) + (showStreet ? 3 : 0)
      const extent = Math.max(halfHeight + padding, (halfWidth + padding) / aspect)
      camera.left = -extent * aspect
      camera.right = extent * aspect
      camera.top = extent
      camera.bottom = -extent
      camera.updateProjectionMatrix()
      renderer.setSize(element.clientWidth, element.clientHeight)
      render()
    }

    // hover: highlight the structure and show its real footprint in m²
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let hovered = null
    const highlight = (group, on) => group?.traverse((item) => {
      if (item.material?.emissive) item.material.emissive.setHex(on ? 0x24324a : 0x000000)
    })
    const onMove = (event) => {
      const box = renderer.domElement.getBoundingClientRect()
      pointer.set((event.clientX - box.left) / box.width * 2 - 1, -(event.clientY - box.top) / box.height * 2 + 1)
      raycaster.setFromCamera(pointer, camera)
      let target = null
      for (const hit of raycaster.intersectObjects(pickable, true)) {
        let node = hit.object
        while (node && !node.userData.info) node = node.parent
        if (node) { target = node; break }
      }
      if (target !== hovered) {
        highlight(hovered, false)
        highlight(target, true)
        hovered = target
        if (target) {
          card.firstChild.textContent = target.userData.info.title
          card.lastChild.textContent = target.userData.info.detail
        }
        render()
      }
      card.hidden = !target
      renderer.domElement.style.cursor = target ? 'pointer' : ''
      if (target) card.style.transform = `translate(${event.clientX - box.left + 14}px, ${event.clientY - box.top + 14}px)`
    }
    const onLeave = () => {
      highlight(hovered, false)
      hovered = null
      card.hidden = true
      render()
    }
    renderer.domElement.addEventListener('pointermove', onMove)
    renderer.domElement.addEventListener('pointerleave', onLeave)

    const observer = new ResizeObserver(resize)
    observer.observe(element)
    const themeWatch = new MutationObserver(() => { paintBackdrop(); render() })
    if (!theme) themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    controls.addEventListener('change', render)
    controlsRef.current = controls
    resize()
    return () => {
      controlsRef.current = null
      observer.disconnect()
      themeWatch.disconnect()
      controls.dispose()
      renderer.domElement.removeEventListener('pointermove', onMove)
      renderer.domElement.removeEventListener('pointerleave', onLeave)
      for (const { el } of labels) el.remove()
      card.hidden = true
      scene.traverse((object) => {
        object.geometry?.dispose()
        object.material?.dispose()
      })
      sun.shadow.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [boundary, objects, streetSide, gate, gates, showStreet, terrain, redLine, zones, neighbors, theme])

  if (unavailable) return <div className="scene-fallback">
    <LayoutView boundary={boundary} objects={objects} streetSide={streetSide} gate={gate} gates={gates}
      showStreet={showStreet} terrain={terrain} redLine={redLine} zones={zones} />
    <p className="hint">Энэ браузер дээр 2D зураг харуулж байна.</p>
  </div>
  return <div className={`scene-shell${showLabels ? '' : ' labels-off'}`}>
    <div className="scene-canvas" ref={host} />
    <div className="scene-labels" ref={overlay} aria-hidden="true" />
    <div className="scene-tooltip" ref={tip} role="status" hidden><strong /><span /></div>
    <div className="scene-controls">
      <span>Чирж эргүүлнэ · Гүйлгэж томруулна · Барилга дээр очиход талбай харагдана</span>
      <div>
        <button type="button" aria-pressed={showLabels} onClick={() => setShowLabels(!showLabels)}>
          {showLabels ? 'Хэмжээс нуух' : 'Хэмжээс харуулах'}</button>
        <button type="button" onClick={() => controlsRef.current?.reset()}>Анхны харагдац</button>
      </div>
    </div>
  </div>
}
