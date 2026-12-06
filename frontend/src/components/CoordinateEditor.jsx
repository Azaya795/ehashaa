import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { emptyCorners, matchesPrintedArea, MAX_CORNERS } from '../cadastralText'
import { IMPORT_RETRY } from '../constants'
import CadastralPreview from './CadastralPreview'

function scanNotice(values) {
  if (values.status === 'unreadable') return { error: true, text: IMPORT_RETRY }
  if (values.status === 'ambiguous') return { error: true, text: 'Хэд хэдэн боломжит хүснэгт илэрлээ. Нэгж талбарын X, Y хүснэгтийг бүтнээр нь хүрээлээд дахин уншуулна уу.' }
  const count = values.corners.flat().filter(Boolean).length
  if (values.status === 'partial') return { error: true, text: `${count} утга танилаа. Бүх мөрийг хүрээлж дахин уншуулах эсвэл дутуу булангаа нэмж оруулна уу.` }
  if (values.status === 'area_mismatch') return { error: true,
    text: `Таньсан булангаар ойролцоогоор ${Math.round(values.estimatedArea)} м² гарлаа. Зурагт бичсэн ${values.printedArea} м² болон булангийн тоог тулгана уу.` }
  const recognized = `${values.corners.length} булангийн ${count} утгыг танилаа.`
  if (values.epsg === 'local') return { text: `${recognized} Дотоод X, Y утгаа эх зурагтай тулгаад хил баталгаажуулна уу.` }
  return { text: `${recognized} ${values.epsg
    ? 'Булангийн тоо, солбицлыг эх зурагтай тулгаад хилээ баталгаажуулна уу.'
    : 'Зураг дээрх EPSG буюу UTM бүсийг доороос сонгоно уу.'}` }
}

export default function CoordinateEditor({ onPlot, confirmed, onTrace }) {
  const [corners, setCorners] = useState(() => confirmed?.corners.map((row) => row.map(String)) ?? emptyCorners())
  const [epsg, setEpsg] = useState(() => confirmed?.epsg?.toString() ?? '')
  const [printedArea, setPrintedArea] = useState(() => confirmed?.printed_area?.toString() ?? '')
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [photo, setPhoto] = useState(null)
  const [showPhoto, setShowPhoto] = useState(false)
  const [manual, setManual] = useState(Boolean(confirmed))
  const scanController = useRef(null)
  const fileInput = useRef(null)
  const task = useRef(0)
  const geographic = epsg === '4326'
  const complete = epsg !== '' && corners.length >= 3
    && corners.every((row) => row.every((value) => value.trim() !== '' && Number.isFinite(Number(value))))

  useEffect(() => () => { task.current += 1; scanController.current?.abort() }, [])

  async function readFile(file, options) {
    if (!file) return
    const supported = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
      || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name))
    if (!supported || file.size > 15 * 1024 * 1024) {
      setNotice({ error: true, text: '15 МБ хүртэлх JPG, PNG эсвэл WebP зураг сонгоно уу.' })
      return
    }
    const id = ++task.current
    scanController.current?.abort()
    const controller = new AbortController()
    scanController.current = controller
    if (!options) {
      setPhoto(file)
      setShowPhoto(false)
      setCorners(emptyCorners())
      setEpsg('')
      setPrintedArea('')
      setManual(false)
    }
    setBusy(true)
    setProgress('Зураг бэлтгэж байна…')
    setNotice(null)
    try {
      const { readCadastralNumbers } = await import('../cadastralOcr')
      const values = await readCadastralNumbers(file, { ...options, signal: controller.signal, onProgress: (message) => {
        if (id === task.current) setProgress(message)
      } })
      if (id !== task.current) return
      if (!options || values.status !== 'unreadable') setCorners(values.corners)
      setEpsg((previous) => values.epsg || (options ? previous : ''))
      setPrintedArea((previous) => values.printedArea || (options ? previous : ''))
      setNotice(scanNotice(values))
      if (['complete', 'area_mismatch', 'partial'].includes(values.status)) setManual(true)
      if (values.status !== 'complete') setShowPhoto(true)
    } catch {
      if (id === task.current) {
        setShowPhoto(true)
        setNotice({ error: true, text: IMPORT_RETRY })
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
    const local = epsg === 'local'
    const request = { epsg: local ? 'local' : Number(epsg), corners: corners.map((row) => row.map(Number)), printed_area: printedArea ? Number(printedArea) : null }
    setNotice(null)
    setBusy(true)
    setProgress('Талбайн хилийг шалгаж байна…')
    try {
      const plot = await api.coordinates(request)
      if (id !== task.current) return
      if (plot.area_difference_m2 !== null && !matchesPrintedArea(plot.area, plot.printed_area)) {
        setNotice({ error: true, text: `Солбицлоор ${plot.area} м² гарлаа. Зурагт бичсэн ${plot.printed_area} м² болон бүх булангаа нягтална уу.` })
        return
      }
      onPlot({ ...plot, request, name: local ? 'Дотоод солбицлоор уншсан талбар' : 'Кадастрын талбар',
        source: local ? 'local-coordinates' : 'coordinates' })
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
        {photo && <button type="button" aria-expanded={showPhoto} aria-controls="cadastral-source"
          onClick={() => setShowPhoto(!showPhoto)}>{showPhoto ? 'Зураг хураах' : 'Зураг харах'}</button>}
      </div>
      {!photo && !busy && <p className="hint">Булангийн X, Y хүснэгттэй кадастрын зураг · JPG, PNG, WebP</p>}
      {progress && <p className="hint" role="status">{progress}</p>}
      {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'error' : 'hint'}>{notice.text}</p>}
      {photo && notice?.error && !busy && <div className="upload-row">
        <button type="button" onClick={() => onTrace(photo)}>Энэ зургаас хил зурах</button>
      </div>}
      {photo && <div id="cadastral-source" hidden={!showPhoto}>
        {showPhoto && <CadastralPreview key={`${photo.name}-${photo.lastModified}`} file={photo} busy={busy}
          onRead={(options) => readFile(photo, options)} />}
      </div>}
      <button type="button" className="link manual-link" aria-expanded={manual} aria-controls="coordinate-values"
        onClick={() => setManual(!manual)}>{manual ? 'Солбицлын хүснэгт хураах' : 'Солбицлыг гараар оруулах'}</button>
      <div id="coordinate-values" className="coordinate-form" hidden={!manual}>
      <label>Солбицлын систем
        <select value={epsg} onChange={(event) => setEpsg(event.target.value)} disabled={busy}>
          <option value="">EPSG код сонгох</option>
          {[45, 46, 47, 48, 49, 50].map((zone) => <option key={zone} value={32600 + zone}>UTM {zone}N · EPSG:{32600 + zone}</option>)}
          <option value="4326">WGS 84 · уртраг, өргөрөг</option>
          <option value="local">Дотоод солбицол · X, Y метрээр</option>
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
      <button className="primary" disabled={!complete || busy}>Хил баталгаажуулах</button>
      </div>
    </form>
  )
}
