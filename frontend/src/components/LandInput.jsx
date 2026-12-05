// Step 1: the user chooses HOW to give the land plot.
import { useEffect, useState } from 'react'
import { api } from '../api'
import BoundaryEditor from './BoundaryEditor'

export default function LandInput({ onPlot }) {
  const [tab, setTab] = useState('sample')
  const [samples, setSamples] = useState([])
  const [width, setWidth] = useState(20)
  const [length, setLength] = useState(30)
  const [error, setError] = useState(null)

  useEffect(() => {
    api.samples().then(setSamples).catch((e) => setError(e.message))
  }, [])

  function chooseSample(id) {
    const s = samples.find((x) => x.id === id)
    if (s) onPlot({ boundary: s.boundary, source: 'sample', name: `${s.name} (SAMPLE)` })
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
        <button className={tab === 'sample' ? 'active' : ''} onClick={() => setTab('sample')}>Жишээ газар</button>
        <button className={tab === 'dims' ? 'active' : ''} onClick={() => setTab('dims')}>Хэмжээ оруулах</button>
        <button className={tab === 'image' ? 'active' : ''} onClick={() => setTab('image')}>Зураг (кадастр)</button>
      </div>

      {tab === 'sample' && (
        <select defaultValue="" onChange={(e) => chooseSample(e.target.value)}>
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

      {tab === 'image' && <BoundaryEditor onPlot={onPlot} />}
      {error && <p className="error">{error}</p>}
    </div>
  )
}
