// Upload a map image, click the plot corners, calibrate the scale,
// then send everything to the backend to get the boundary in meters.
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { IMPORT_RETRY } from '../constants'

export default function BoundaryEditor({ onPlot, initialFile }) {
  const svgRef = useRef(null)
  const [file, setFile] = useState(initialFile)
  const [image, setImage] = useState(null) // { url, w, h }
  const [mode, setMode] = useState('boundary') // 'boundary' | 'calibrate'
  const [points, setPoints] = useState([])
  const [alternatives, setAlternatives] = useState([])
  const [calib, setCalib] = useState([])
  const [distance, setDistance] = useState('')
  const [drag, setDrag] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!file) return
    let active = true
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { if (active) setImage({ file, url, w: img.naturalWidth, h: img.naturalHeight }) }
    img.onerror = () => { if (active) setMsg({ error: true, text: IMPORT_RETRY }) }
    img.src = url
    return () => { active = false; URL.revokeObjectURL(url) }
  }, [file])

  function onFile(event) {
    const selected = event.target.files[0]
    event.target.value = ''
    if (!selected) return
    if (selected.size > 15 * 1024 * 1024 || !/\.(png|webp|jpe?g)$/i.test(selected.name)) {
      setMsg({ error: true, text: '15 МБ хүртэлх JPG, PNG эсвэл WebP зураг оруулна уу.' })
      return
    }
    setFile(selected)
    setPoints([])
    setCalib([])
    setAlternatives([])
    setMsg(null)
    setMode('boundary')
  }

  // Mouse position -> image pixel coordinates (works at any zoom level).
  function toImagePoint(e) {
    const svg = svgRef.current
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const p = pt.matrixTransform(svg.getScreenCTM().inverse())
    return [Math.round(Math.max(0, Math.min(image.w, p.x))), Math.round(Math.max(0, Math.min(image.h, p.y)))]
  }

  function onClick(e) {
    const p = toImagePoint(e)
    if (mode === 'boundary') {
      setAlternatives([])
      setPoints([...points, p])
    }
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
      setPoints(r.points)
      setAlternatives(r.alternatives ?? [])
      setMsg({ text: r.alternatives?.length ? 'Хоёр өөр шугам илэрлээ. Баримт дээрх кадастрын хилийг сонгоно уу.'
        : 'Санал болгосон булангуудыг эх зурагтай тулгаад масштабаа тохируулна уу.' })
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
        image: { url: URL.createObjectURL(file), width: image.w * r.meters_per_pixel, height: image.h * r.meters_per_pixel,
                 offsetX: r.image_offset_m[0], offsetY: r.image_offset_m[1] },
      })
      setMsg({ text: `Хилийн тооцоо ${r.area} м².` })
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
      <input type="file" aria-label="Хил зурах газрын зураг" accept="image/png,image/jpeg,image/webp" onChange={onFile} disabled={busy} />

      {image && image.file === file && (
        <>
          <div className="toolbar">
            <button className={mode === 'boundary' ? 'active' : ''} onClick={() => setMode('boundary')}>
              1. Хилийн цэг тавих
            </button>
            <button className={mode === 'calibrate' ? 'active' : ''} onClick={() => setMode('calibrate')}>
              2. Масштаб (2 цэг)
            </button>
            <button onClick={autoDetect} disabled={busy}>Хил автоматаар олох</button>
            <button onClick={() => setPoints(points.slice(0, -1))} disabled={!points.length}>Сүүлийн цэг устгах</button>
            <button onClick={() => { setPoints([]); setCalib([]); setAlternatives([]) }}>Цэвэрлэх</button>
          </div>
          <p className="hint">
            {mode === 'boundary'
              ? 'Дээрээс эгц авсан зурагт газрын булангуудыг дарааллаар дарна уу.'
              : 'Зай нь мэдэгдэх хоёр цэгийг дараад бодит хэмжээг оруулна уу.'}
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
            {alternatives.map((ring, index) => <polygon key={index} points={ring.map((p) => p.join(',')).join(' ')}
              fill="none" stroke={index === 0 ? '#217f8c' : '#ab5130'} strokeWidth={r / 2}
              strokeDasharray={index === 0 ? undefined : r} />)}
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
          {alternatives.length > 0 && <div className="upload-row">
            {alternatives.map((ring, index) => <button key={index} onClick={() => { setPoints(ring); setAlternatives([]); setMsg(null) }}>
              {index === 0 ? 'Цэнхэр шугам' : 'Улбар шугам'}
            </button>)}
          </div>}

          <div className="row">
            <label>
              Улаан 2 цэгийн бодит зай (м):
              <input type="number" min="0" step="0.1" value={distance} onChange={(e) => setDistance(e.target.value)} />
            </label>
            <button className="primary" onClick={confirm} disabled={!canConfirm || busy}>
              Хил батлах
            </button>
          </div>
        </>
      )}
      {msg && <p role={msg.error ? 'alert' : 'status'} className={msg.error ? 'error' : 'ok'}>{msg.text}</p>}
    </div>
  )
}
