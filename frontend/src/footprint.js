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
