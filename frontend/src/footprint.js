// Recover the dimensions along the footprint's own axes from its map polygon.
export function footprintFrame({ polygon, rotation_deg = 0 }) {
  const [cx, cy] = polygon.reduce(([x, y], [px, py]) => [x + px, y + py], [0, 0])
    .map((coordinate) => coordinate / polygon.length)
  const angle = rotation_deg * Math.PI / 180
  const c = Math.cos(angle), s = Math.sin(angle)
  const points = polygon.map(([x, y]) => [
    c * (x - cx) + s * (y - cy),
    -s * (x - cx) + c * (y - cy),
  ])
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y)
  return { cx, cy, angle, points, width: Math.max(...xs) - Math.min(...xs), length: Math.max(...ys) - Math.min(...ys) }
}

// Real footprint area in m²: a ger is round, everything else is its polygon (shoelace formula).
export function footprintArea(object) {
  if (object.type === 'ger') return Math.PI * (Math.min(object.width, object.length) / 2) ** 2
  const ring = object.polygon
  return Math.abs(ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length]
    return sum + x * ny - nx * y
  }, 0)) / 2
}

const number = new Intl.NumberFormat('mn-MN', { maximumFractionDigits: 1 })

// "10 × 8 м · 80 м²" (or "Ø 5 м · 19.6 м²" for a ger).
export function footprintSummary(object) {
  const size = object.type === 'ger'
    ? `Ø ${number.format(Math.min(object.width, object.length))} м`
    : `${number.format(object.width)} × ${number.format(object.length)} м`
  return `${size} · ${number.format(footprintArea(object))} м²`
}
