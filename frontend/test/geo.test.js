import assert from 'node:assert/strict'
import test from 'node:test'
import { insetPolygon, metersToLatLng, polygonGap } from '../src/geo.js'

test('plot meters map back onto the corners that were drawn', () => {
  const lonlat = [[106.92, 47.945], [106.9203, 47.945], [106.9203, 47.9447], [106.92, 47.9447]]
  const boundary = [[0, 0.6], [22.4, 0], [23.2, 33.4], [0.8, 34]]
  const place = metersToLatLng(boundary, lonlat)
  boundary.forEach((point, i) => {
    const [lat, lon] = place(point)
    assert.ok(Math.abs(lat - lonlat[i][1]) < 2e-6)
    assert.ok(Math.abs(lon - lonlat[i][0]) < 2e-6)
  })
})

test('insetPolygon pulls each fence in by its own setback', () => {
  const ring = insetPolygon([[0, 0], [20, 0], [20, 35], [0, 35]], [3, 3, 5, 3])
  assert.deepEqual(ring.map((point) => point.map((value) => Math.round(value * 1000) / 1000)),
    [[3, 3], [17, 3], [17, 30], [3, 30]])
  const reversed = insetPolygon([[0, 35], [20, 35], [20, 0], [0, 0]], 2)
  assert.deepEqual(reversed.map((point) => point.map((value) => Math.round(value * 1000) / 1000)),
    [[2, 33], [18, 33], [18, 2], [2, 2]])
})

test('polygonGap measures the shortest gap between two footprints', () => {
  const gap = polygonGap([[0, 0], [2, 0], [2, 2], [0, 2]], [[5, 1], [7, 1], [7, 3], [5, 3]])
  assert.equal(gap.distance, 3)
  assert.deepEqual([gap.from[0], gap.to[0]], [2, 5])
})
