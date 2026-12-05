// Draws a land plot and its objects as SVG.
// Coordinates are meters; y grows down; the top side is the street.
import { TYPE_INFO } from '../constants'

const toPoints = (poly) => poly.map(([x, y]) => `${x},${y}`).join(' ')

export default function LayoutView({ boundary, objects = [], showEdges = false, height = 320 }) {
  const xs = boundary.map((p) => p[0])
  const ys = boundary.map((p) => p[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const size = Math.max(maxX - minX, maxY - minY)
  const pad = size * 0.08
  const font = size / 28
  const top = minY - pad - font * 2 // room for the street label

  return (
    <svg
      className="layout-svg"
      viewBox={`${minX - pad} ${top} ${maxX - minX + 2 * pad} ${maxY - top + pad}`}
      style={{ height }}
    >
      {/* street */}
      <rect x={minX - pad} y={top} width={maxX - minX + 2 * pad} height={font * 1.8} fill="#d9d9d9" />
      <text x={(minX + maxX) / 2} y={top + font * 1.25} fontSize={font} textAnchor="middle" fill="#555">
        ГУДАМЖ
      </text>

      {/* land plot */}
      <polygon points={toPoints(boundary)} fill="#f4f1de" stroke="#222" strokeWidth={size / 150} />

      {/* edge lengths */}
      {showEdges &&
        boundary.map((p, i) => {
          const q = boundary[(i + 1) % boundary.length]
          const len = Math.hypot(q[0] - p[0], q[1] - p[1])
          return (
            <text key={i} x={(p[0] + q[0]) / 2} y={(p[1] + q[1]) / 2} fontSize={font} textAnchor="middle" fill="#1d3557">
              {len.toFixed(1)} м
            </text>
          )
        })}

      {/* objects */}
      {objects
        .filter((o) => o.placed)
        .map((o, i) => {
          const info = TYPE_INFO[o.type]
          const cx = o.polygon.reduce((s, p) => s + p[0], 0) / o.polygon.length
          const cy = o.polygon.reduce((s, p) => s + p[1], 0) / o.polygon.length
          return (
            <g key={i}>
              <polygon points={toPoints(o.polygon)} fill={info.color} fillOpacity={0.9} stroke="#333" strokeWidth={size / 300} />
              <text x={cx} y={cy} fontSize={font} textAnchor="middle" fill="#111">
                {info.label}
              </text>
              <text x={cx} y={cy + font * 1.1} fontSize={font * 0.8} textAnchor="middle" fill="#333">
                {o.width}×{o.length} м
              </text>
            </g>
          )
        })}
    </svg>
  )
}
