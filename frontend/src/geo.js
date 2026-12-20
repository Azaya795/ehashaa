// Converts plot meters (x east, y south) back to [lat, lon] for the satellite map.
// Over one yard the projection is linear, so a least-squares fit through the fence corners is exact enough.
export function metersToLatLng(boundary, lonlat) {
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length
  const mx = mean(boundary.map(([x]) => x)), my = mean(boundary.map(([, y]) => y))
  const mLon = mean(lonlat.map(([lon]) => lon)), mLat = mean(lonlat.map(([, lat]) => lat))
  let xx = 0, xy = 0, yy = 0
  const right = { lon: [0, 0], lat: [0, 0] }
  boundary.forEach(([px, py], i) => {
    const x = px - mx, y = py - my
    xx += x * x; xy += x * y; yy += y * y
    right.lon[0] += x * (lonlat[i][0] - mLon); right.lon[1] += y * (lonlat[i][0] - mLon)
    right.lat[0] += x * (lonlat[i][1] - mLat); right.lat[1] += y * (lonlat[i][1] - mLat)
  })
  const det = xx * yy - xy * xy
  const solve = ([a, b]) => [(a * yy - b * xy) / det, (b * xx - a * xy) / det]
  const lon = solve(right.lon), lat = solve(right.lat)
  return ([x, y]) => [mLat + lat[0] * (x - mx) + lat[1] * (y - my), mLon + lon[0] * (x - mx) + lon[1] * (y - my)]
}

// Moves every edge of a convex ring inward by its own distance (meters) and returns the new corners.
export function insetPolygon(ring, distances) {
  const n = ring.length
  const signedArea = ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % n]
    return sum + x * ny - nx * y
  }, 0)
  const turn = signedArea > 0 ? 1 : -1
  const lines = ring.map(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % n]
    const length = Math.hypot(bx - ax, by - ay)
    const ux = (bx - ax) / length, uy = (by - ay) / length
    const d = typeof distances === 'number' ? distances : distances[i]
    const nx = -uy * turn, ny = ux * turn
    return { px: ax + nx * d, py: ay + ny * d, ux, uy }
  })
  return lines.map((line, i) => {
    const prev = lines[(i - 1 + n) % n]
    const det = prev.ux * line.uy - prev.uy * line.ux
    if (Math.abs(det) < 1e-9) return [line.px, line.py]
    const t = ((line.px - prev.px) * line.uy - (line.py - prev.py) * line.ux) / det
    return [prev.px + prev.ux * t, prev.py + prev.uy * t]
  })
}

function segmentPoint([ax, ay], [bx, by], [px, py]) {
  const dx = bx - ax, dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
  return [ax + dx * t, ay + dy * t]
}

// Shortest gap between two non-overlapping polygons, with the two closest points.
export function polygonGap(a, b) {
  let best = { distance: Infinity, from: a[0], to: b[0] }
  for (const [ring, other, flip] of [[a, b, false], [b, a, true]]) {
    for (const point of ring) {
      other.forEach((start, i) => {
        const near = segmentPoint(start, other[(i + 1) % other.length], point)
        const distance = Math.hypot(near[0] - point[0], near[1] - point[1])
        if (distance < best.distance) best = flip ? { distance, from: near, to: point } : { distance, from: point, to: near }
      })
    }
  }
  return best
}
