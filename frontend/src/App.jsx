import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { api } from './api'
import CompliancePanel from './components/CompliancePanel'
import ExplanationPanel from './components/ExplanationPanel'
import FitPanel from './components/FitPanel'
import LandInput from './components/LandInput'
import LayoutView from './components/LayoutView'
import ObjectSelector from './components/ObjectSelector'
import ResultsTable from './components/ResultsTable'
import RulesAsk from './components/RulesAsk'
import { AI_NAMES, DEFAULT_OBJECTS, GATE_INFO, TYPE_INFO } from './constants'

const PlotScene = lazy(() => import('./components/PlotScene'))

const DEMO_BOUNDARY = [[0, 0], [34, 0], [36, 26], [2, 29]]
const rectangle = (type, x, y, width, length) => ({
  type, width, length, placed: true, polygon: [[x, y], [x + width, y], [x + width, y + length], [x, y + length]],
})
const DEMO_OBJECTS = [
  rectangle('ger', 5, 4, 5, 5),
  rectangle('house', 13, 5, 10, 8),
  rectangle('toilet', 31, 3, 1.5, 1.8),
  rectangle('parking', 25, 15, 4, 5),
  rectangle('green', 5, 15, 14, 9),
  rectangle('greenhouse', 21, 18, 3, 5),
]
const DEMO_GATES = [
  { kind: 'vehicle', edge: [3, 4], width_m: 3.5, start: [29.2, 26.6], end: [25.71, 26.91],
    clearance: [[29.2, 26.6], [25.71, 26.91], [25.46, 24.12], [28.95, 23.81]] },
  { kind: 'pedestrian', edge: [3, 4], width_m: 1, start: [25.26, 26.95], end: [24.26, 27.04],
    clearance: [[25.26, 26.95], [24.26, 27.04], [24.13, 25.54], [25.13, 25.45]] },
]
const NO_GATES = []
const NO_OBJECTS = []
const CARDINAL = { top: 'Хойд', right: 'Зүүн', bottom: 'Өмнөд', left: 'Баруун' }
const BEARINGS = ['хойд', 'зүүн хойд', 'зүүн', 'зүүн өмнөд', 'өмнөд', 'баруун өмнөд', 'баруун', 'баруун хойд']
const fmt = new Intl.NumberFormat('mn-MN', { maximumFractionDigits: 2 })

function layoutRequest(plot, objects, rules, gateHint) {
  return {
    boundary: plot.boundary,
    objects: objects.filter((item) => item.enabled)
      .map(({ type, width, length }) => ({ type, width: Number(width), length: Number(length) })),
    ...rules,
    min_spacing: Number(rules.min_spacing),
    setback: Number(rules.setback),
    gate_hint: gateHint,
  }
}

function SiteSummary({ site, onUseAccess, adopted }) {
  if (!site) return <p className="site-status" role="status">Өндөржилт, ойролцоох замыг шалгаж байна…</p>
  const { terrain, access } = site
  return <div className="site-context">
    <section>
      <h3>Газрын ерөнхий налуу</h3>
      {terrain.status === 'available' ? <>
        <p><strong>{fmt.format(terrain.grade_pct)}%</strong> <span className="muted">({fmt.format(terrain.grade_deg)}°)</span>
          {terrain.downhill_deg !== null && ` · ${BEARINGS[Math.round(terrain.downhill_deg / 45) % 8]} зүг рүү намсана`}
        </p>
        <p className="hint">Copernicus GLO-30 · 30 м ангилал.</p>
      </> : <p className="hint">Өндрийн мэдээлэл авах боломжгүй байна. Налуу тодорхойгүй.</p>}
    </section>
    <section>
      <h3>Барилга барих нөхцөл</h3>
      <p className="hint">Газрын зориулалт, үерийн эрсдэл, хөрсний даацыг нягталсны дараа шийднэ.
        {' '}<a href="https://legalinfo.mn/mn/detail?lawId=16390402482361" target="_blank" rel="noreferrer">Инженерийн судалгааны норм</a>
      </p>
    </section>
    <section>
      <h3>Машины орц</h3>
      {access.status === 'candidate' ? <>
        <p><strong>{CARDINAL[access.side]} тал, {access.edge.join('–')} булангийн хооронд</strong></p>
        <p className="hint">
          <a href={access.road_url} target="_blank" rel="noreferrer">OSM-д тэмдэглэсэн зам</a> хүртэл {fmt.format(access.distance_m)} м шулуун зай.
          Гарц, нэвтрэх эрхийг газар дээр нягтална.
        </p>
        <button type="button" onClick={() => onUseAccess(access)} disabled={adopted}>
          {adopted ? 'Орцод сонгосон' : 'Энэ талыг орцод сонгох'}
        </button>
      </> : <p className="hint">
        {access.status === 'unavailable' ? 'Замын мэдээлэл авах боломжгүй байна.' : 'Хилийн дагуу машинтай холбогдох боломжит тал илрээгүй.'}
        {' '}Орцын талыг мэдэж байвал доороос сонгоно уу.
      </p>}
    </section>
  </div>
}

export default function App() {
  const [health, setHealth] = useState(null)
  const [healthError, setHealthError] = useState(null)
  const [page, setPage] = useState('plan')
  const [plot, setPlot] = useState(null)
  const [site, setSite] = useState(null)
  const [adopted, setAdopted] = useState(false)
  const [objects, setObjects] = useState(DEFAULT_OBJECTS)
  const [rules, setRules] = useState({
    rules_mode: 'standard', street_side: 'top', street_kind: 'street', min_spacing: 2, setback: 1.5,
  })
  const [streetChosen, setStreetChosen] = useState(false)
  const [useAI, setUseAI] = useState(true)
  const [result, setResult] = useState(null)
  const [fit, setFit] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [view, setView] = useState('3d')
  const [onImage, setOnImage] = useState(true)
  const [loading, setLoading] = useState(false)
  const [explaining, setExplaining] = useState(false)
  const [error, setError] = useState(null)
  const runId = useRef(0)
  const workspace = useRef(null)
  const gateHint = adopted ? site?.access.point : null
  const invalidSize = objects.some(({ enabled, width, length }) => enabled && [width, length].some((value) =>
    !Number.isFinite(Number(value)) || Number(value) < 0.5 || Number(value) > 200))

  useEffect(() => { api.health().then(setHealth).catch((error) => setHealthError(error.message)) }, [])

  useEffect(() => {
    if (!plot?.request) return
    let cancelled = false
    api.siteContext(plot.request)
      .then((data) => { if (!cancelled) setSite(data) })
      .catch(() => { if (!cancelled) setSite({ terrain: { status: 'unavailable' }, access: { status: 'unavailable' } }) })
    return () => { cancelled = true }
  }, [plot])

  useEffect(() => {
    if (!plot || !streetChosen || invalidSize) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api.fit(layoutRequest(plot, objects, rules, gateHint), controller.signal)
        .then((data) => { if (!controller.signal.aborted) setFit({ data }) })
        .catch(() => { if (!controller.signal.aborted) setFit({ error: true }) })
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [plot, streetChosen, invalidSize, objects, rules, gateHint])

  function clearResult() {
    runId.current += 1
    setResult(null)
    setFit(null)
    setSelectedId(null)
    setLoading(false)
    setExplaining(false)
    setError(null)
  }

  function choosePlot(value) {
    clearResult()
    setSite(null)
    setAdopted(false)
    setStreetChosen(value.source !== 'coordinates')
    setPlot(value)
  }

  function changeRules(value) {
    const next = typeof value === 'function' ? value(rules) : value
    if (next.street_side !== rules.street_side) {
      setAdopted(false)
      setStreetChosen(true)
    }
    clearResult()
    setRules(next)
  }

  function useAccess(access) {
    clearResult()
    setRules((current) => ({ ...current, street_side: access.side, street_kind: 'access' }))
    setAdopted(true)
    setStreetChosen(true)
  }

  function selectSize(type, { width, length }) {
    clearResult()
    setObjects((current) => current.map((object) => object.type === type
      ? { ...object, width, length, enabled: true } : object))
  }

  async function generate() {
    const id = ++runId.current
    setLoading(true)
    setError(null)
    try {
      const data = await api.generate(layoutRequest(plot, objects, rules, gateHint), false)
      if (id !== runId.current) return
      setResult(data)
      setSelectedId(data.layouts[0]?.id)
      setLoading(false)
      workspace.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      if (useAI && health?.ai_provider) {
        setExplaining(true)
        const ai = await api.explain(data)
        if (id !== runId.current) return
        setResult({ ...data, overall: ai.overall,
          layouts: data.layouts.map((layout) => ({
            ...layout, explanation: ai.explanations[layout.id] ?? layout.explanation,
          })),
        })
      }
    } catch (error) {
      if (id === runId.current) setError(error.message)
    } finally {
      if (id === runId.current) {
        setLoading(false)
        setExplaining(false)
      }
    }
  }

  const selected = result?.layouts.find((item) => item.id === selectedId) ?? result?.layouts[0]
  const sceneBoundary = result?.boundary ?? plot?.boundary ?? DEMO_BOUNDARY
  const sceneObjects = selected?.objects ?? (plot ? NO_OBJECTS : DEMO_OBJECTS)
  const realPlot = plot?.source === 'coordinates'
  const gate = site?.access.status === 'candidate' && !streetChosen ? site.access : null
  const entrances = result?.entrances ?? fit?.data?.entrances
  const gates = plot ? entrances?.gates ?? NO_GATES : DEMO_GATES
  const streetSide = plot ? result?.street_side ?? rules.street_side : 'bottom'
  const nothingSelected = !objects.some((object) => object.enabled)
  const area = result?.land_area ?? plot?.area ?? fit?.data?.land_area
  const withToilet = objects.some((object) => object.enabled && object.type === 'toilet')

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="brand-mark" aria-hidden="true" /><strong>eHashaa</strong></div>
        <nav aria-label="Үндсэн цэс">
          <button className={page === 'plan' ? 'current' : ''} aria-current={page === 'plan' ? 'page' : undefined}
            onClick={() => setPage('plan')}>Төлөвлөлт</button>
          <button className={page === 'rules' ? 'current' : ''} aria-current={page === 'rules' ? 'page' : undefined}
            onClick={() => setPage('rules')}>Норм дүрэм</button>
        </nav>
        <span className={healthError ? 'connection offline' : 'connection'}>
          <i aria-hidden="true" />{healthError ? 'Холболт тасарсан' : health ? 'Холбогдсон' : 'Холбож байна'}
        </span>
      </header>

      {page === 'plan' ? <>
        <div className="page-heading">
          <h1>Хашааны төлөвлөлт</h1>
          <p>Газрынхаа хил, орц, байгууламжийн байршлыг нэг дор хараарай.</p>
        </div>
        <main className="workbench">
          <aside className="panel controls-panel">
            <section className="control-section">
              <h2>Газрын хил</h2>
              <LandInput onPlot={choosePlot} plot={plot} />
              {plot && <p className="plot-selected"><strong>{plot.name}</strong>{area !== undefined && <> · {fmt.format(area)} м²</>}</p>}
              {realPlot && <SiteSummary site={site} onUseAccess={useAccess} adopted={adopted} />}
            </section>

            <section className="control-section">
              <h2>Байрлуулах зүйлс</h2>
              <ObjectSelector objects={objects} setObjects={(value) => { clearResult(); setObjects(value) }}
                rules={rules} setRules={changeRules}
                realPlot={realPlot} streetChosen={streetChosen}
                onStreetChosen={() => setStreetChosen(true)} />
              {withToilet && <p className="sanitation-note hint">
                Нүхэн жорлонг төлөвлөлтөд оруулсан байшин, гэрээс 8 м-ээс ойртуулахгүй. Бүхээгийг тойруулж 0.5 м хаяавч үлдээнэ.
                Хөршийн барилга, худаг, усны эх үүсвэр, үерийн усны зам, салхины чиглэлийг газар дээр нягтална.
                {' '}<a href={fit?.data?.toilet_source_url ?? 'https://baigal.gs.gov.mn/wp-content/uploads/2023/06/MNS-5924-FULL.pdf#page=10'}
                  target="_blank" rel="noreferrer">MNS 5924:2015, Хүснэгт 2</a>
              </p>}
              {plot && streetChosen && <FitPanel fit={fit} invalidSize={invalidSize} rules={rules}
                objects={objects} onSize={selectSize} />}
            </section>

            <div className="generate-section">
              {health?.ai_provider && <label className="check">
                <input type="checkbox" checked={useAI} onChange={(event) => setUseAI(event.target.checked)} />
                Саналыг {AI_NAMES[health.ai_provider]}-аар тайлбарлуулах
              </label>}
              <button className="primary big" onClick={generate}
                disabled={!plot || loading || invalidSize || nothingSelected || (realPlot && !streetChosen)}>
                {loading ? 'Хувилбар тооцож байна…' : 'Төлөвлөлт гаргах'}
              </button>
              {realPlot && !streetChosen && <p className="hint">Төлөвлөлт гаргахаасаа өмнө орцын талыг сонгоно уу.</p>}
              {(error || healthError) && <p className="error" role="alert">{error || healthError}</p>}
            </div>
          </aside>

          <section className="workspace" ref={workspace} aria-label="Төлөвлөлтийн зураг">
            <div className="viewer panel">
              <div className="viewer-header">
                <div>
                  <h2>{selected ? `Хувилбар ${selected.id}` : plot ? 'Газрын зураг' : 'Жишээ төлөвлөлт'}</h2>
                  <p>{selected?.strategy_label || (plot ? plot.name : 'Гэр, байшинтай модон хашаа')}</p>
                </div>
                <div className="view-switch" aria-label="Дүрслэлийн хэлбэр">
                  <button className={view === '3d' ? 'active' : ''} onClick={() => setView('3d')}>3D</button>
                  <button className={view === '2d' ? 'active' : ''} onClick={() => setView('2d')}>Дээрээс</button>
                </div>
              </div>
              {view === '3d' ? (
                <Suspense fallback={<div className="scene-loading">Зураг ачаалж байна…</div>}>
                  <PlotScene boundary={sceneBoundary} objects={sceneObjects} streetSide={streetSide}
                    gate={gate} gates={gates} showStreet={!realPlot} />
                </Suspense>
              ) : (
                <div className="top-view">
                  <LayoutView boundary={sceneBoundary} objects={sceneObjects} streetSide={streetSide}
                    zones={result?.buildable_zones} gate={gate} gates={gates} showStreet={!realPlot} showEdges
                    image={onImage ? plot?.image : null} height="100%" />
                </div>
              )}
              <div className="viewer-footer">
                <div className="scene-legend">
                  {sceneObjects.filter((object) => object.placed).map((object, i) => (
                    <span key={`${object.type}-${i}`}><i style={{ background: TYPE_INFO[object.type].color }} />
                      {TYPE_INFO[object.type].label}
                    </span>
                  ))}
                  {gates.map(({ kind, width_m }) => <span key={kind}>
                    <i style={{ background: GATE_INFO[kind].color }} />{GATE_INFO[kind].label} · {fmt.format(width_m)} м
                  </span>)}
                  {gate && <span><i className="gate-swatch" />Боломжит орц</span>}
                </div>
                {view === '2d' && plot?.image && <label className="check"><input type="checkbox"
                  checked={onImage} onChange={(event) => setOnImage(event.target.checked)} />Эх зураг</label>}
                {area !== undefined && <span className="area-label">{fmt.format(area)} м²</span>}
              </div>
            </div>

            {result && selected && <div className="result-panels">
              <div className="alternatives" aria-label="Төлөвлөлтийн хувилбарууд">
                {result.layouts.map((layout) => (
                  <button key={layout.id} className={layout.id === selected.id ? 'selected' : ''}
                    aria-pressed={layout.id === selected.id} onClick={() => setSelectedId(layout.id)}>
                    <strong>Хувилбар {layout.id}</strong>
                    <span>{fmt.format(layout.metrics.green_area)} м² ногоон талбай</span>
                  </button>
                ))}
              </div>
              <div className="result-detail panel">
                <dl className="metrics">
                  <div><dt>Барилга</dt><dd>{fmt.format(selected.metrics.building_area)} м²</dd></div>
                  <div><dt>Ногоон талбай</dt><dd>{fmt.format(selected.metrics.green_area)} м²</dd></div>
                  <div><dt>Багтсан зүйлс</dt><dd>{selected.metrics.placed_count} / {selected.metrics.requested_count}</dd></div>
                </dl>
                {selected.objects.filter((object) => !object.placed).map((object) => (
                  <p key={object.type} className="error small">{TYPE_INFO[object.type].label} · {object.note}</p>
                ))}
                <CompliancePanel items={selected.compliance} summary={selected.compliance_summary} />
                <details><summary>Саналын тайлбар</summary>
                  <ExplanationPanel explanation={selected.explanation} loading={explaining} />
                  <ul className="assumptions">{result.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
                </details>
                <details><summary>Хувилбаруудыг харьцуулах</summary><ResultsTable layouts={result.layouts} /></details>
              </div>
            </div>}
          </section>
        </main>
      </> : <main className="reference-page">
        <div className="page-heading"><h1>Норм дүрэм</h1><p>Төлөвлөлтийн эх сурвалж, заалтуудыг хайх.</p></div>
        <section className="panel"><RulesAsk /></section>
      </main>}
    </div>
  )
}
