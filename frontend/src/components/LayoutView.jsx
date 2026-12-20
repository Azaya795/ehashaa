// Draws a land plot and its objects as SVG.
// Coordinates are meters; y grows down. The street can be on any side.
import { useEffect, useRef, useState } from 'react'
import { GATE_INFO, SLOPE_LABELS, TOILET_APRON, TYPE_INFO } from '../constants'
import { footprintFrame, footprintSummary } from '../footprint'

const toPoints = (poly) => poly.map(([x, y]) => `${x},${y}`).join(' ')

function SurfaceMarks({ object }) {
  const { cx, cy, width, length } = footprintFrame(object)
  const w = width / 2, d = length / 2
  const transform = `translate(${cx} ${cy}) rotate(${object.rotation_deg ?? 0})`
  if (object.type === 'basketball') return <g transform={transform} fill="none" stroke="#faf8ec" strokeWidth={.055}>
    <rect x={-w * .9} y={-d * .9} width={w * 1.8} height={d * 1.8} />
    <rect x={-w * .34} y={-d * .9} width={w * .68} height={d * .64} />
    <path d={`M ${-w * .34} ${-d * .26} A ${w * .34} ${w * .34} 0 0 0 ${w * .34} ${-d * .26}`} />
  </g>
  if (object.type === 'garden' || object.vehicles > 1) {
    const garden = object.type === 'garden'
    const count = garden ? Math.min(10, Math.floor(width)) : object.vehicles - 1
    return <g transform={transform} stroke={garden ? '#546538' : '#fffef1'} strokeWidth={garden ? .14 : .06}>
      {Array.from({ length: count }, (_, index) => {
        const x = -w + 2 * w * (index + 1) / (count + 1)
        return <line key={index} x1={x} x2={x} y1={-d * .88} y2={d * .88} />
      })}
    </g>
  }
  return null
}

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
  boundary, objects = [], streetSide = 'top', image = null, showEdges = false,
  showStreet = true, gate = null, gates = [], height = 320, terrain, redLine, draftPoint, onPick, neighbors = [], zones = null,
}) {
  const svgRef = useRef(null)
  const [keyboardPoint, setKeyboardPoint] = useState(null)
  const [hovered, setHovered] = useState(null)
  const picking = Boolean(onPick)
  useEffect(() => { if (picking) svgRef.current?.focus() }, [picking])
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
  const slopeX = vb.x + font * 1.5, slopeY = vb.y + vb.h - font * 2
  const steep = terrain?.grade_pct >= 9

  function pick(event) {
    const svg = event.currentTarget
    const matrix = svg.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    if (point.x >= vb.x && point.x <= vb.x + vb.w && point.y >= vb.y && point.y <= vb.y + vb.h) {
      onPick([Number(point.x.toFixed(3)), Number(point.y.toFixed(3))])
    }
  }

  function movePoint(event) {
    const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const move = moves[event.key]
    const [lastX, lastY] = keyboardPoint ?? [minX, minY]
    const x = Math.max(vb.x, Math.min(vb.x + vb.w, lastX))
    const y = Math.max(vb.y, Math.min(vb.y + vb.h, lastY))
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onPick([x, y])
    } else if (move) {
      event.preventDefault()
      const step = event.shiftKey ? size * .0075 : size * .03
      setKeyboardPoint([Math.max(vb.x, Math.min(vb.x + vb.w, x + move[0] * step)),
        Math.max(vb.y, Math.min(vb.y + vb.h, y + move[1] * step))])
    }
  }

  return (
    <svg ref={svgRef} className={`layout-svg${picking ? ' pick-point' : ''}`} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      style={{ height }} onClick={picking ? pick : undefined} onKeyDown={picking ? movePoint : undefined}
      tabIndex={picking ? 0 : undefined} aria-label={picking ? 'Сумтай товчоор цэгт очоод Enter дарна уу.' : 'Хашааны дээрээс харсан зураг'}>
      {/* original cadastral image, scaled to meters */}
      {image && (
        <image href={image.url} x={-image.offsetX} y={-image.offsetY} width={image.width} height={image.height}
          preserveAspectRatio="none" opacity={0.9} />
      )}

      {/* street */}
      {showStreet && <><rect x={street.x} y={street.y} width={street.w} height={street.h} style={{ fill: 'var(--plan-street)' }} />
      <text x={sx} y={sy + font * 0.35} fontSize={font} textAnchor="middle" style={{ fill: 'var(--plan-street-text)' }}
        transform={vertical ? `rotate(-90 ${sx} ${sy})` : undefined}>
        Гудамж
      </text></>}

      {neighbors.map((points, index) => <polygon key={index} points={toPoints(points)} fill="#b9bab4" fillOpacity={.6}
        stroke="#85877f" strokeWidth={size / 420} strokeDasharray={`${font * .2} ${font * .12}`}>
        <title>Хөршийн барилга (OpenStreetMap)</title>
      </polygon>)}

      {/* land plot */}
      <polygon points={toPoints(boundary)} fillOpacity={image ? 0.26 : 1} strokeWidth={size / 170}
        style={{ fill: steep ? 'var(--plan-yard-steep)' : 'var(--plan-yard)', stroke: 'var(--plan-edge)' }} />

      {objects.filter((object) => object.placed && object.drive).map((object, index) =>
        <polygon key={index} points={toPoints(object.drive)} fill="#d7d8ce" stroke="#898d85" strokeWidth={size / 460}>
          <title>Зогсоол руу орох зам, маневрын зай</title>
        </polygon>
      )}

      {/* where buildings may stand: setbacks from the fence and street (red dashes) */}
      {zones?.house?.map((zone, i) => (
        <polygon key={i} points={toPoints(zone)} fill="none" stroke="#e0322f" strokeWidth={size / 330}
          strokeDasharray={`${size / 75} ${size / 120}`} strokeLinejoin="round">
          <title>Барилга барих хязгаар: хашаа, гудамжнаас барих зай</title>
        </polygon>
      ))}

      {gates.map(({ kind, clearance }) =>
        <polygon key={kind} points={toPoints(clearance)} fill={GATE_INFO[kind].color} fillOpacity={0.15} />
      )}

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
              dominantBaseline="central" fontSize={font * .87} textAnchor="middle"
              paintOrder="stroke" strokeWidth={font * .14} strokeLinejoin="round" style={{ fill: 'var(--ink)', stroke: 'var(--canvas)' }}>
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
            <g key={i} className="plan-object" onPointerEnter={() => setHovered({ object: o, cx, cy })}
              onPointerLeave={() => setHovered(null)}>
              <title>{info.label} · {footprintSummary(o)}{o.vehicles ? ` · ${o.vehicles} машин` : ''}</title>
              {apron && <rect x={cx - apron.width / 2 - TOILET_APRON} y={cy - apron.length / 2 - TOILET_APRON}
                width={apron.width + 2 * TOILET_APRON} height={apron.length + 2 * TOILET_APRON}
                transform={`rotate(${o.rotation_deg ?? 0} ${cx} ${cy})`}
                fill="#c7bba7" stroke="#91664c" strokeWidth={size / 420} strokeDasharray={`${font * .14} ${font * .10}`} />}
              {ger ? <>
                <circle cx={cx} cy={cy} r={radius} fill={info.color} stroke="#634a34" strokeWidth={size / 300} />
                <line x1={cx - radius * .19} y1={cy + radius * .99} x2={cx + radius * .19}
                  y2={cy + radius * .99} stroke="#634a34" strokeWidth={font * .23} />
              </> : <polygon points={toPoints(o.polygon)} fill={info.color} fillOpacity={0.9} stroke="#333" strokeWidth={size / 300} />}
              {(['basketball', 'garden'].includes(o.type) || o.vehicles > 1) && <SurfaceMarks object={o} />}
              <circle cx={cx} cy={cy} r={font * .45} fill="#fffefa" stroke="#435241" strokeWidth={font * .048} />
              <text x={cx} y={cy} fontSize={font * .52} textAnchor="middle" dominantBaseline="central" fill="#222d24">
                {i + 1}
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
      {redLine && <g aria-label="Тэмдэглэсэн улаан шугам">
        <polyline points={toPoints(redLine)} fill="none" stroke="#fffaf0" strokeWidth={font * .27} />
        <polyline points={toPoints(redLine)} fill="none" stroke="#bd302f" strokeWidth={font * .17}
          strokeDasharray={`${font * .52} ${font * .16}`} />
      </g>}
      {hovered && !picking && (() => {
        const text = `${TYPE_INFO[hovered.object.type].label} · ${footprintSummary(hovered.object)}`
        const width = text.length * font * .36 + font * .8
        const top = Math.max(vb.y + font * .2, hovered.cy - font * 2.1)
        const left = Math.min(Math.max(vb.x + font * .2, hovered.cx - width / 2), vb.x + vb.w - width - font * .2)
        return <g pointerEvents="none" aria-hidden="true">
          <rect x={left} y={top} width={width} height={font * 1.05} rx={font * .5} fill="#1d2838" stroke="#5fd0c3" strokeWidth={font * .05} />
          <text x={left + width / 2} y={top + font * .54} fontSize={font * .6} textAnchor="middle" dominantBaseline="central"
            fill="#f3f7fb" fontWeight="600">{text}</text>
        </g>
      })()}
      {draftPoint && <circle cx={draftPoint[0]} cy={draftPoint[1]} r={font * .25} fill="#bd302f" />}
      {picking && keyboardPoint && <circle cx={keyboardPoint[0]} cy={keyboardPoint[1]} r={font * .23}
        fill="#fffdfa" stroke="#bd302f" strokeWidth={font * .11} />}
      {terrain && <g aria-label={`${terrain.grade_pct}% налуу · ${SLOPE_LABELS[terrain.suitability]}`}>
        <rect x={slopeX - font * .65} y={slopeY - font * .68} width={font * 4.15} height={font * 1.3}
          rx={font * .2} fill="#fffdf5" stroke={steep ? '#b35137' : '#577350'} strokeWidth={font * .045} />
        {terrain.downhill_deg != null && <path d={`M ${-font * .17} ${-font * .07} L 0 ${font * .25} ${font * .17} ${-font * .07} M 0 ${-font * .33} V ${font * .25}`}
          transform={`translate(${slopeX} ${slopeY}) rotate(${-terrain.downhill_deg})`}
          fill="none" stroke={steep ? '#ab412b' : '#365839'} strokeWidth={font * .095} strokeLinecap="round" />}
        <text x={slopeX + font * .55} y={slopeY} dominantBaseline="central" fontSize={font * .53}
          fill={steep ? '#953721' : '#365839'}>{terrain.grade_pct}% налуу</text>
      </g>}
      <g aria-label="Хойд зүг">
        <text x={northX} y={northY} fontSize={font * .8} textAnchor="middle" fill="currentColor">Х</text>
        <path d={`M ${northX} ${northY + font * .24} l ${font * .23} ${font * .7} l ${-font * .23} ${-font * .18} l ${-font * .23} ${font * .18} Z`}
          fill="currentColor" />
      </g>
    </svg>
  )
}
