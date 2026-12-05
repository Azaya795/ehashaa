import assert from 'node:assert/strict'
import test from 'node:test'
import { footprintFrame } from '../src/footprint.js'

test('rotates the model around the polygon center without inflating its dimensions', () => {
  const rotation_deg = 17
  const a = rotation_deg * Math.PI / 180
  const c = Math.cos(a), s = Math.sin(a)
  const corner = ([x, y]) => [20 + c * x - s * y, 30 + s * x + c * y]
  const rectangle = [[-4, -6], [4, -6], [4, 6], [-4, 6]]
  const result = footprintFrame({ polygon: rectangle.map(corner), rotation_deg })
  assert.ok(Math.abs(result.width - 8) < 1e-9)
  assert.ok(Math.abs(result.length - 12) < 1e-9)
  assert.ok(Math.abs(result.cx - 20) < 1e-9)
  assert.ok(Math.abs(result.cy - 30) < 1e-9)
  result.points.forEach(([x, y], index) => {
    assert.ok(Math.abs(x - rectangle[index][0]) < 1e-9)
    assert.ok(Math.abs(y - rectangle[index][1]) < 1e-9)
  })
})
