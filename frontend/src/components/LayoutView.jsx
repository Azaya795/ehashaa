// Draws a land plot and its objects as SVG.
// Coordinates are meters; y grows down. The street can be on any side.
// Optional: the uploaded cadastral image underneath, and dashed "buildable zone" outlines.
import { TYPE_INFO } from '../constants'

const toPoints = (poly) => poly.map(([x, y]) => `${x},${y}`).join(' ')

export default function LayoutView({
  boundary, objects = [], streetSide = 'top', zones = null, image = null, showEdges = false, height = 320,
}) {
  const xs = boundary.map((p) => p[0])
  const ys = boundary.map((p) => p[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const size = Math.max(maxX - minX, maxY - minY)
  const pad = size * 0.08
  const font = size / 28
  const band = font * 1.8

  // Room for the street band on its side.
  const vb = {
    x: minX - pad - (streetSide === 'left' ? band : 0),
    y: minY - pad - (streetSide === 'top' ? band : 0),
  }
  vb.w = maxX + pad + (streetSide === 'right' ? band : 0) - vb.x
  vb.h = maxY + pad + (streetSide === 'bottom' ? band : 0) - vb.y

  const street = {
    top: { x: vb.x, y: vb.y, w: vb.w, h: band },
    bottom: { x: vb.x, y: vb.y + vb.h - band, w: vb.w, h: band },
    left: { x: vb.x, y: vb.y, w: band, h: vb.h },
    right: { x: vb.x + vb.w - band, y: vb.y, w: band, h: vb.h },
  }[streetSide]
  const vertical = streetSide === 'left' || streetSide === 'right'
  const sx = street.x + street.w / 2, sy = street.y + street.h / 2

  return (
    <svg className="layout-svg" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} style={{ height }}>
      {/* original cadastral image, scaled to meters */}
      {image && (
        <image href={image.url} x={-image.offsetX} y={-image.offsetY} width={image.width} height={image.height}
          preserveAspectRatio="none" opacity={0.9} />
      )}

      {/* street */}
      <rect x={street.x} y={street.y} width={street.w} height={street.h} fill="#d9d9d9" opacity={0.9} />
      <text x={sx} y={sy + font * 0.35} fontSize={font} textAnchor="middle" fill="#555"
        transform={vertical ? `rotate(-90 ${sx} ${sy})` : undefined}>
        ГУДАМЖ
      </text>

      {/* land plot */}
      <polygon points={toPoints(boundary)} fill="#f4f1de" fillOpacity={image ? 0.35 : 1}
        stroke="#222" strokeWidth={size / 150} />

      {/* where the house may stand according to the norms */}
      {zones?.house?.map((z, i) => (
        <polygon key={i} points={toPoints(z)} fill="none" stroke="#c0392b" strokeWidth={size / 400}
          strokeDasharray={`${size / 80} ${size / 120}`} />
      ))}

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
