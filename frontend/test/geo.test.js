import assert from 'node:assert/strict'
import test from 'node:test'
import { metersToLatLng } from '../src/geo.js'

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
