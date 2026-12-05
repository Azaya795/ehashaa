// Draws a land plot and its objects as SVG.
// Coordinates are meters; y grows down. The street can be on any side.
// Optional: the uploaded cadastral image underneath, and dashed "buildable zone" outlines.
import { GATE_INFO, TOILET_APRON, TYPE_INFO } from '../constants'
import { footprintFrame } from '../footprint'

const toPoints = (poly) => poly.map(([x, y]) => `${x},${y}`).join(' ')

function SwingArcs({ gate, font, color }) {
  const { start, end, clearance, width_m, kind } = gate
  const dx = clearance[3][0] - start[0], dy = clearance[3][1] - start[1]
  const depth = Math.hypot(dx, dy)
  const leaves = kind === 'vehicle' ? [start, end] : [start]
  const closed = kind === 'vehicle' ? [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2] : end
  const swing = (width_m / leaves.length) / depth
  return leaves.map(([x, y]) => {
    const [cx, cy] = closed
    const ox = dx * swing, oy = dy * swing
    return <path key={x + ',' + y} d={`M ${cx} ${cy} Q ${cx + ox} ${cy + oy} ${x + ox} ${y + oy} L ${x} ${y}`}
      fill="none" stroke={color} strokeWidth={font * .08} strokeDasharray={`${font * .1} ${font * .09}`} />
  })
}

export default function LayoutView({
  boundary, objects = [], streetSide = 'top', zones = null, image = null, showEdges = false,
  showStreet = true, gate = null, gates = [], height = 320,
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
  const northX = vb.x + vb.w - font * 1.1
  const northY = vb.y + font * 1.35

  return (
    <svg className="layout-svg" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} style={{ height }}>
      {/* original cadastral image, scaled to meters */}
      {image && (
        <image href={image.url} x={-image.offsetX} y={-image.offsetY} width={image.width} height={image.height}
          preserveAspectRatio="none" opacity={0.9} />
      )}

      {/* street */}
      {showStreet && <><rect x={street.x} y={street.y} width={street.w} height={street.h} fill="#dedbd2" opacity={0.9} />
      <text x={sx} y={sy + font * 0.35} fontSize={font} textAnchor="middle" fill="#4d574e"
        transform={vertical ? `rotate(-90 ${sx} ${sy})` : undefined}>
        Гудамж
      </text></>}

      {/* land plot */}
      <polygon points={toPoints(boundary)} fill="#ecebdc" fillOpacity={image ? 0.35 : 1}
        stroke="#765336" strokeWidth={size / 140} />

      {gates.map(({ kind, clearance }) =>
        <polygon key={kind} points={toPoints(clearance)} fill={GATE_INFO[kind].color} fillOpacity={0.15} />
      )}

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
          const x = (p[0] + q[0]) / 2
          const y = (p[1] + q[1]) / 2
          const upright = Math.abs(q[1] - p[1]) > Math.abs(q[0] - p[0])
          const labelX = x + (upright ? Math.sign(x - (minX + maxX) / 2) * font * .85 : 0)
          const labelY = y + (upright ? 0 : Math.sign(y - (minY + maxY) / 2) * font * .7)
          return (
            <text key={i} x={labelX} y={labelY} transform={upright ? `rotate(-90 ${labelX} ${labelY})` : undefined}
              dominantBaseline="central" fontSize={font * .87} textAnchor="middle" fill="#334b40"
              paintOrder="stroke" stroke="#f6f3e8" strokeWidth={font * .14} strokeLinejoin="round">
              {len.toFixed(1)} м
            </text>
          )
        })}
      {gate?.point && (
        <g>
          <circle cx={gate.point[0]} cy={gate.point[1]} r={size / 67} fill="#a45135" stroke="#fff" strokeWidth={size / 230} />
          <text x={gate.point[0]} y={gate.point[1] - font * 0.7} fontSize={font * 0.85}
            textAnchor="middle" fill="#713e2b">Боломжит орц</text>
        </g>
      )}

      {/* objects */}
      {objects
        .filter((o) => o.placed)
        .map((o, i) => {
          const info = TYPE_INFO[o.type]
          const cx = o.polygon.reduce((s, p) => s + p[0], 0) / o.polygon.length
          const cy = o.polygon.reduce((s, p) => s + p[1], 0) / o.polygon.length
          const ger = o.type === 'ger'
          const radius = Math.min(o.width, o.length) / 2
          const apron = o.type === 'toilet' ? footprintFrame(o) : null
          return (
            <g key={i}>
              {apron && <rect x={cx - apron.width / 2 - TOILET_APRON} y={cy - apron.length / 2 - TOILET_APRON}
                width={apron.width + 2 * TOILET_APRON} height={apron.length + 2 * TOILET_APRON}
                transform={`rotate(${o.rotation_deg ?? 0} ${cx} ${cy})`}
                fill="#c7bba7" stroke="#91664c" strokeWidth={size / 420} strokeDasharray={`${font * .14} ${font * .10}`} />}
              {ger ? <>
                <circle cx={cx} cy={cy} r={radius} fill={info.color} stroke="#634a34" strokeWidth={size / 300} />
                <line x1={cx - radius * .19} y1={cy + radius * .99} x2={cx + radius * .19}
                  y2={cy + radius * .99} stroke="#634a34" strokeWidth={font * .23} />
              </> : <polygon points={toPoints(o.polygon)} fill={info.color} fillOpacity={0.9} stroke="#333" strokeWidth={size / 300} />}
              <text x={cx} y={cy} fontSize={font * .86} textAnchor="middle" fill="#111"
                paintOrder="stroke" stroke="#f6f3e8" strokeWidth={font * .14} strokeLinejoin="round">
                {info.label}
              </text>
              <text x={cx} y={cy + font * .97} fontSize={font * .73} textAnchor="middle" fill="#333"
                paintOrder="stroke" stroke="#f6f3e8" strokeWidth={font * .14} strokeLinejoin="round">
                {ger ? `Ø ${radius * 2} м` : `${o.width}×${o.length} м`}
              </text>
            </g>
          )
        })}
      {gates.map((opening) => {
        const { kind, start, end, width_m } = opening
        const { color, label } = GATE_INFO[kind]
        return <g key={kind}>
          <title>{label} · {width_m} м · Дотогш нээгдэнэ</title>
          <line x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]} stroke="#fffdf1" strokeWidth={size / 59} />
          <line x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]} stroke={color} strokeWidth={size / 88} />
          <SwingArcs gate={opening} font={font} color={color} />
        </g>
      })}
      <g aria-label="Хойд зүг">
        <text x={northX} y={northY} fontSize={font * .8} textAnchor="middle" fill="#3b4b3d">Х</text>
        <path d={`M ${northX} ${northY + font * .24} l ${font * .23} ${font * .7} l ${-font * .23} ${-font * .18} l ${-font * .23} ${font * .18} Z`}
          fill="#3b4b3d" />
      </g>
    </svg>
  )
}
