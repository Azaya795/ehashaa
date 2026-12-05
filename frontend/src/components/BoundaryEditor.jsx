// Upload a map image, click the plot corners, calibrate the scale,
// then send everything to the backend to get the boundary in meters.
import { useRef, useState } from 'react'
import { api } from '../api'

export default function BoundaryEditor({ onPlot }) {
  const svgRef = useRef(null)
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null) // { url, w, h }
  const [mode, setMode] = useState('boundary') // 'boundary' | 'calibrate'
  const [points, setPoints] = useState([])
  const [calib, setCalib] = useState([])
  const [distance, setDistance] = useState('')
  const [drag, setDrag] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  function onFile(e) {
    const f = e.target.files[0]
    if (!f) return
    if (!['image/png', 'image/jpeg'].includes(f.type)) {
      setMsg({ error: true, text: 'Зөвхөн JPG эсвэл PNG зураг оруулна уу.' })
      return
    }
    const url = URL.createObjectURL(f)
    const img = new Image()
    img.onload = () => setImage({ url, w: img.naturalWidth, h: img.naturalHeight })
    img.src = url
    setFile(f)
    setPoints([])
    setCalib([])
    setMsg(null)
  }

  // Mouse position -> image pixel coordinates (works at any zoom level).
  function toImagePoint(e) {
    const svg = svgRef.current
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const p = pt.matrixTransform(svg.getScreenCTM().inverse())
    return [Math.round(p.x), Math.round(p.y)]
  }

  function onClick(e) {
    const p = toImagePoint(e)
    if (mode === 'boundary') setPoints([...points, p])
    else setCalib(calib.length >= 2 ? [p] : [...calib, p])
  }

  function onMove(e) {
    if (drag === null) return
    const p = toImagePoint(e)
    if (drag.kind === 'b') setPoints(points.map((q, i) => (i === drag.i ? p : q)))
    else setCalib(calib.map((q, i) => (i === drag.i ? p : q)))
  }

  async function autoDetect() {
    setBusy(true)
    setMsg(null)
    try {
      const r = await api.detect(file)
      setPoints(r.points.map(([x, y]) => [Math.round(x), Math.round(y)]))
      setMsg({ text: 'OpenCV хил санал болголоо. Цэгүүдийг шалгаад шаардлагатай бол чирж засна уу.' })
    } catch (err) {
      setMsg({ error: true, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function confirm() {
    setBusy(true)
    setMsg(null)
    try {
      const r = await api.fromPixels({
        points,
        calibration_p1: calib[0],
        calibration_p2: calib[1],
        calibration_distance_m: Number(distance),
      })
      onPlot({
        boundary: r.boundary, area: r.area, source: 'image', name: file.name,
        // everything needed to draw the layout ON TOP of this image (in meters)
        image: { url: image.url, width: image.w * r.meters_per_pixel, height: image.h * r.meters_per_pixel,
                 offsetX: r.image_offset_m[0], offsetY: r.image_offset_m[1] },
      })
      setMsg({ text: `Хил батлагдлаа: ${r.area} м² (1 pixel = ${r.meters_per_pixel} м)` })
    } catch (err) {
      setMsg({ error: true, text: err.message })
    } finally {
      setBusy(false)
    }
  }

  const r = image ? Math.max(image.w, image.h) / 120 : 5
  const canConfirm = points.length >= 3 && calib.length === 2 && Number(distance) > 0

  return (
    <div className="boundary-editor">
      <input type="file" accept="image/png,image/jpeg" onChange={onFile} />

      {image && (
        <>
          <div className="toolbar">
            <button className={mode === 'boundary' ? 'active' : ''} onClick={() => setMode('boundary')}>
              1. Хилийн цэг тавих
            </button>
            <button className={mode === 'calibrate' ? 'active' : ''} onClick={() => setMode('calibrate')}>
              2. Масштаб (2 цэг)
            </button>
            <button onClick={autoDetect} disabled={busy}>Автоматаар илрүүлэх (OpenCV)</button>
            <button onClick={() => setPoints(points.slice(0, -1))} disabled={!points.length}>Сүүлийн цэг устгах</button>
            <button onClick={() => { setPoints([]); setCalib([]) }}>Цэвэрлэх</button>
          </div>
          <p className="hint">
            {mode === 'boundary'
              ? 'Газрын булангуудыг дарааллаар нь дарна уу. Цэгийг чирж засах боломжтой. Дээд тал нь гудамж гэж тооцогдоно.'
              : 'Зураг дээрх масштабын шугам эсвэл хэмжээ нь мэдэгдэх хананы 2 үзүүрийг дарж, бодит зайг метрээр оруулна уу.'}
          </p>

          <svg
            ref={svgRef}
            className="editor-svg"
            viewBox={`0 0 ${image.w} ${image.h}`}
            onClick={onClick}
            onPointerMove={onMove}
            onPointerUp={() => setDrag(null)}
            onPointerLeave={() => setDrag(null)}
          >
            <image href={image.url} width={image.w} height={image.h} />
            {points.length > 1 && (
              <polygon points={points.map((p) => p.join(',')).join(' ')} fill="rgba(42,157,143,0.25)" stroke="#2a9d8f" strokeWidth={r / 2} />
            )}
            {points.map((p, i) => (
              <circle key={'b' + i} cx={p[0]} cy={p[1]} r={r} fill="#2a9d8f" stroke="white" strokeWidth={r / 4}
                style={{ cursor: 'move' }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => { e.stopPropagation(); setDrag({ kind: 'b', i }) }} />
            ))}
            {calib.length === 2 && (
              <line x1={calib[0][0]} y1={calib[0][1]} x2={calib[1][0]} y2={calib[1][1]} stroke="#e63946" strokeWidth={r / 2} strokeDasharray={r} />
            )}
            {calib.map((p, i) => (
              <circle key={'c' + i} cx={p[0]} cy={p[1]} r={r} fill="#e63946" stroke="white" strokeWidth={r / 4}
                style={{ cursor: 'move' }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => { e.stopPropagation(); setDrag({ kind: 'c', i }) }} />
            ))}
          </svg>

          <div className="row">
            <label>
              Улаан 2 цэгийн бодит зай (м):
              <input type="number" min="0" step="0.1" value={distance} onChange={(e) => setDistance(e.target.value)} />
            </label>
            <button className="primary" onClick={confirm} disabled={!canConfirm || busy}>
              Хил батлах
            </button>
          </div>
          {!canConfirm && (
            <p className="hint">
              Шаардлага: хилийн ≥3 цэг ({points.length}), масштабын 2 цэг ({calib.length}/2), бодит зай.
              Масштабгүй зургаас метр тооцох боломжгүй.
            </p>
          )}
        </>
      )}
      {msg && <p className={msg.error ? 'error' : 'ok'}>{msg.text}</p>}
    </div>
  )
}
