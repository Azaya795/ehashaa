import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { emptyCorners, MAX_CORNERS } from '../cadastralText'
import CadastralPreview from './CadastralPreview'

function scanNotice(values) {
  if (values.status === 'ambiguous') return { error: true, text: 'Хэд хэдэн боломжит хүснэгт илэрлээ. Нэгж талбарын X, Y хүснэгтийг бүтнээр нь хүрээлээд дахин уншуулна уу.' }
  const count = values.corners.flat().filter(Boolean).length
  if (values.status === 'partial') return { error: true, text: `${count} утга танилаа. Бүх мөрийг хүрээлж дахин уншуулах эсвэл дутуу булангаа нэмж оруулна уу.` }
  if (values.status === 'area_mismatch') return { error: true, text: 'Таньсан солбицлын талбай зурагт бичсэн дүнтэй зөрж байна. Солбицол болон талбайн утгыг эх зурагтай тулгана уу.' }
  const recognized = `${values.corners.length} булангийн ${count} утгыг танилаа.`
  return { text: `${recognized} ${values.epsg
    ? 'Булангийн тоо, солбицлыг эх зурагтай тулгаад хилээ баталгаажуулна уу.'
    : 'Зураг дээрх EPSG буюу UTM бүсийг доороос сонгоно уу.'}` }
}

export default function CoordinateEditor({ onPlot, confirmed }) {
  const [corners, setCorners] = useState(() => confirmed?.corners.map((row) => row.map(String)) ?? emptyCorners())
  const [epsg, setEpsg] = useState(() => confirmed?.epsg?.toString() ?? '')
  const [printedArea, setPrintedArea] = useState(() => confirmed?.printed_area?.toString() ?? '')
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [photo, setPhoto] = useState(null)
  const [showPhoto, setShowPhoto] = useState(false)
  const fileInput = useRef(null)
  const task = useRef(0)
  const geographic = epsg === '4326'
  const complete = epsg !== '' && corners.length >= 3
    && corners.every((row) => row.every((value) => value.trim() !== '' && Number.isFinite(Number(value))))

  useEffect(() => () => { task.current += 1 }, [])

  async function readFile(file, options) {
    if (!file) return
    const supported = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
      || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name))
    if (!supported || file.size > 15 * 1024 * 1024) {
      setNotice({ error: true, text: '15 МБ хүртэлх JPG, PNG эсвэл WebP зураг сонгоно уу.' })
      return
    }
    const id = ++task.current
    if (!options) {
      setPhoto(file)
      setShowPhoto(false)
      setCorners(emptyCorners())
      setEpsg('')
      setPrintedArea('')
    }
    setBusy(true)
    setProgress('Зураг бэлтгэж байна…')
    setNotice(null)
    try {
      const { readCadastralNumbers } = await import('../cadastralOcr')
      const values = await readCadastralNumbers(file, { ...options, onProgress: (message) => {
        if (id === task.current) setProgress(message)
      } })
      if (id !== task.current) return
      setCorners(values.corners)
      setEpsg((previous) => values.epsg || (options ? previous : ''))
      setPrintedArea((previous) => values.printedArea || (options ? previous : ''))
      setNotice(scanNotice(values))
      if (values.status !== 'complete') setShowPhoto(true)
    } catch {
      if (id === task.current) {
        setShowPhoto(true)
        setNotice({ error: true, text: 'Зургийг боловсруулахад алдаа гарлаа. Өөр зураг сонгох эсвэл утгаа хүснэгтэд гараар оруулна уу.' })
      }
    } finally {
      if (id === task.current) {
        setBusy(false)
        setProgress('')
      }
    }
  }

  async function confirm(event) {
    event.preventDefault()
    if (!complete || busy) return
    const id = ++task.current
    const request = { epsg: Number(epsg), corners: corners.map((row) => row.map(Number)), printed_area: printedArea ? Number(printedArea) : null }
    setNotice(null)
    setBusy(true)
    setProgress('Талбайн хилийг шалгаж байна…')
    try {
      const plot = await api.coordinates(request)
      if (id !== task.current) return
      if (plot.area_difference_m2 !== null && Math.abs(plot.area_difference_m2) > Math.max(3, plot.printed_area * 0.02)) {
        setNotice({ error: true, text: `Солбицлоор ${plot.area} м² гарлаа. Зурагт бичсэн ${plot.printed_area} м² болон бүх булангаа нягтална уу.` })
        return
      }
      onPlot({ ...plot, request, name: 'Кадастрын талбар', source: 'coordinates' })
    } catch (error) {
      if (id === task.current) setNotice({ error: true, text: error.message })
    } finally {
      if (id === task.current) {
        setBusy(false)
        setProgress('')
      }
    }
  }

  return (
    <form className="coordinate-form" onSubmit={confirm}>
      <div className="upload-row">
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Кадастрын зураг" hidden
          onChange={(event) => { readFile(event.target.files[0]); event.target.value = '' }} />
        <button type="button" disabled={busy} onClick={() => fileInput.current.click()}>Зураг уншуулах</button>
        {!photo && !busy && <span className="hint">JPG, PNG, WebP</span>}
        {photo && <button type="button" aria-expanded={showPhoto} aria-controls="cadastral-source"
          onClick={() => setShowPhoto(!showPhoto)}>{showPhoto ? 'Зураг хураах' : 'Зураг харах'}</button>}
      </div>
      {progress && <p className="hint" role="status">{progress}</p>}
      {photo && <div id="cadastral-source" hidden={!showPhoto}>
        {showPhoto && <CadastralPreview key={`${photo.name}-${photo.lastModified}`} file={photo} busy={busy}
          onRead={(options) => readFile(photo, options)} />}
      </div>}
      <label>Солбицлын систем
        <select value={epsg} onChange={(event) => setEpsg(event.target.value)} disabled={busy}>
          <option value="">EPSG код сонгох</option>
          {[45, 46, 47, 48, 49, 50].map((zone) => <option key={zone} value={32600 + zone}>UTM {zone}N · EPSG:{32600 + zone}</option>)}
          <option value="4326">WGS 84 · уртраг, өргөрөг</option>
        </select>
      </label>
      <table className="coordinate-table">
        <thead><tr><th>Булан</th><th>{geographic ? 'Уртраг' : 'X (м)'}</th><th>{geographic ? 'Өргөрөг' : 'Y (м)'}</th><th /></tr></thead>
        <tbody>{corners.map((row, i) => <tr key={i}><th scope="row">{i + 1}</th>
          {row.map((value, j) => <td key={j}><input inputMode="decimal" value={value}
            aria-label={`${i + 1}-р булан ${j === 0 ? 'X' : 'Y'}`} disabled={busy}
            onChange={(event) => setCorners(corners.map((point, k) => k === i
              ? point.map((coordinate, l) => l === j ? event.target.value.replace(',', '.') : coordinate)
              : point))} /></td>)}
          <td><button type="button" className="corner-remove" aria-label={`${i + 1}-р буланг хасах`}
            disabled={busy || corners.length <= 3} onClick={() => setCorners((rows) => rows.filter((_, index) => index !== i))}>×</button></td>
        </tr>)}</tbody>
      </table>
      <div className="upload-row">
        <button type="button" disabled={busy || corners.length >= MAX_CORNERS}
          onClick={() => setCorners((rows) => [...rows, ['', '']])}>+ Булан нэмэх</button>
      </div>
      <label>Зурагт бичсэн талбай (м², заавал биш)
        <input inputMode="decimal" value={printedArea} onChange={(event) => setPrintedArea(event.target.value.replace(',', '.'))} disabled={busy} />
      </label>
      {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'error' : 'hint'}>{notice.text}</p>}
      <button className="primary" disabled={!complete || busy}>Хил баталгаажуулах</button>
    </form>
  )
}
