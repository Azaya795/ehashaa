import { useEffect, useRef, useState } from 'react'
import { openImage } from '../imageFile'
import { IMPORT_RETRY } from '../constants'

function coordinates(event) {
  const box = event.currentTarget.getBoundingClientRect()
  const clamp = (value) => Math.max(0, Math.min(1, value))
  return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)]
}

function rectangle([ax, ay], [bx, by]) {
  return [Math.min(ax, bx), Math.min(ay, by), Math.abs(ax - bx), Math.abs(ay - by)]
}

export default function CadastralPreview({ file, busy, onRead }) {
  const [rotation, setRotation] = useState(0)
  const [region, setRegion] = useState(null)
  const [ready, setReady] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const canvas = useRef(null)
  const start = useRef(null)

  useEffect(() => {
    let active = true
    openImage(file).then((bitmap) => {
      try {
        if (!active) return
        const rotated = rotation % 180 !== 0
        const scale = Math.min(1, 780 / Math.max(bitmap.width, bitmap.height))
        const width = bitmap.width * scale, height = bitmap.height * scale
        const preview = canvas.current
        preview.width = Math.round(rotated ? height : width)
        preview.height = Math.round(rotated ? width : height)
        const context = preview.getContext('2d')
        context.fillStyle = '#fff'
        context.fillRect(0, 0, preview.width, preview.height)
        context.translate(preview.width / 2, preview.height / 2)
        context.rotate(rotation * Math.PI / 180)
        context.drawImage(bitmap, -width / 2, -height / 2, width, height)
        setReady(true)
      } finally {
        bitmap.close?.()
      }
    }).catch(() => { if (active) setUnavailable(true) })
    return () => { active = false }
  }, [file, rotation])

  const selection = region && { left: region[0] * 100 + '%', top: region[1] * 100 + '%',
    width: region[2] * 100 + '%', height: region[3] * 100 + '%' }

  return <div className="cadastral-preview">
    <p className="hint">Нэгж талбарын X, Y хүснэгтийн бүх мөрийг хүрээлж сонгоно. Хажуугаараа орсон зургийг эргүүлж болно.</p>
    {unavailable && <p className="hint">{IMPORT_RETRY}</p>}
    <div className="crop-surface" aria-label="Кадастрын зургийн урьдчилсан харагдац"
      onPointerDown={(event) => {
        if (!ready || busy || event.button !== 0) return
        start.current = coordinates(event)
        setRegion(null)
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => { if (start.current) setRegion(rectangle(start.current, coordinates(event))) }}
      onPointerUp={(event) => {
        if (!start.current) return
        const next = rectangle(start.current, coordinates(event))
        start.current = null
        setRegion(next[2] >= .025 && next[3] >= .025 ? next : null)
      }}
      onPointerCancel={() => { start.current = null; setRegion(null) }}>
      <canvas ref={canvas} hidden={!ready} />
      {selection && <div className="crop-selection" style={selection} aria-hidden="true" />}
    </div>
    <div className="upload-row">
      <button type="button" disabled={!ready || busy} onClick={() => {
        setRegion(null); setRotation((angle) => (angle + 90) % 360)
      }}>90° эргүүлэх</button>
      <button type="button" disabled={!ready || busy} onClick={() => onRead({ region, rotation })}>
        {region ? 'Хүснэгтийг унших' : 'Зургийг дахин унших'}
      </button>
    </div>
  </div>
}
