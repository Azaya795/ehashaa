// Step 1: the user chooses HOW to give the land plot.
import { useEffect, useState } from 'react'
import { api } from '../api'
import BoundaryEditor from './BoundaryEditor'
import CoordinateEditor from './CoordinateEditor'

export default function LandInput({ onPlot, plot, onOpenMap }) {
  const [tab, setTab] = useState(plot?.request && !plot.drawn ? 'coordinates' : plot && !plot.drawn ? 'sample' : 'map')
  const [samples, setSamples] = useState([])
  const [width, setWidth] = useState(20)
  const [length, setLength] = useState(30)
  const [error, setError] = useState(null)
  const [trace, setTrace] = useState({ open: false, file: null })

  useEffect(() => {
    api.samples().then(setSamples).catch((e) => setError(e.message))
  }, [])

  function chooseSample(id) {
    const s = samples.find((x) => x.id === id)
    if (s) onPlot({ boundary: s.boundary, source: 'sample', name: s.name, id: s.id })
  }

  async function useDimensions() {
    setError(null)
    try {
      const r = await api.rectangle(Number(width), Number(length))
      onPlot({ boundary: r.boundary, area: r.area, source: 'dimensions', name: `${width}×${length} м` })
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <div>
      <div className="tabs">
        <button className={tab === 'map' ? 'active' : ''} onClick={() => { setTab('map'); onOpenMap() }}>Газрын зураг</button>
        <button className={tab === 'coordinates' ? 'active' : ''} onClick={() => setTab('coordinates')}>Кадастр</button>
        <button className={tab === 'sample' ? 'active' : ''} onClick={() => setTab('sample')}>Жишээ газар</button>
        <button className={tab === 'dims' ? 'active' : ''} onClick={() => setTab('dims')}>Хэмжээс</button>
      </div>

      {tab === 'map' && <p className="hint">
        Хиймэл дагуулын зургаас хашаагаа олж, <strong>Хашаагаа зурах</strong> товчийг дараад булан бүрийг нь тойруулан товшино.
        Эхний буланг дахин дарахад хил хаагдаж, орц болон хөршийн барилгыг автоматаар хайна.
      </p>}

      {tab === 'sample' && (
        <select aria-label="Жишээ газар" value={plot?.source === 'sample' ? plot.id : ''} onChange={(e) => chooseSample(e.target.value)}>
          <option value="" disabled>-- Жишээ газар сонгох --</option>
          {samples.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      )}

      {tab === 'dims' && (
        <div className="row">
          <label>Өргөн (м) <input type="number" min="1" value={width} onChange={(e) => setWidth(e.target.value)} /></label>
          <label>Урт (м) <input type="number" min="1" value={length} onChange={(e) => setLength(e.target.value)} /></label>
          <button className="primary" onClick={useDimensions}>Ашиглах</button>
        </div>
      )}

      {tab === 'coordinates' && <>
        <CoordinateEditor onPlot={onPlot} confirmed={plot?.request} onTrace={(file) => setTrace({ open: true, file })} />
        <details className="trace-editor" open={trace.open}
          onToggle={(event) => { const { open } = event.currentTarget; setTrace((prev) => prev.open === open ? prev : { ...prev, open }) }}>
          <summary>Солбицолгүй зургаас хил зурах</summary>
          <BoundaryEditor key={trace.file ? `${trace.file.name}-${trace.file.lastModified}` : 'manual'}
            onPlot={onPlot} initialFile={trace.file} />
        </details>
      </>}
      {error && <p className="error">{error}</p>}
    </div>
  )
}
