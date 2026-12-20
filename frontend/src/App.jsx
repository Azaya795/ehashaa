import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { api } from './api'
import CompliancePanel from './components/CompliancePanel'
import ExplanationPanel from './components/ExplanationPanel'
import FitIssues from './components/FitIssues'
import FitPanel from './components/FitPanel'
import { InfrastructureInputs, InfrastructureResult } from './components/Infrastructure'
import LandInput from './components/LandInput'
import LayoutView from './components/LayoutView'
import ObjectSelector from './components/ObjectSelector'
import ResultsTable from './components/ResultsTable'
import RulesAsk from './components/RulesAsk'
import { AI_NAMES, DEFAULT_OBJECTS, GATE_INFO, replaceObject, SLOPE_LABELS, SUGGESTED_TYPES, TYPE_INFO } from './constants'
import { DEMO_BOUNDARY, DEMO_GATES, DEMO_OBJECTS, DEMO_ZONES } from './demo'
import Landing from './components/Landing'

const PlotScene = lazy(() => import('./components/PlotScene'))
const MapDraw = lazy(() => import('./components/MapDraw'))
const RatingPage = lazy(() => import('./components/RatingPage'))

const NO_GATES = []
const NO_OBJECTS = []
const NO_NEIGHBORS = []
// Narrow service roads only need the 3 m setback (R1); anything else is treated as a street (5 m).
const ACCESS_ROADS = ['service', 'track', 'living_street']
const CARDINAL = { top: 'Хойд', right: 'Зүүн', bottom: 'Өмнөд', left: 'Баруун' }
const BEARINGS = ['хойд', 'зүүн хойд', 'зүүн', 'зүүн өмнөд', 'өмнөд', 'баруун өмнөд', 'баруун', 'баруун хойд']
const fmt = new Intl.NumberFormat('mn-MN', { maximumFractionDigits: 2 })
const INITIAL_INFRASTRUCTURE = { water: 'unknown', sewer: 'unknown', power: 'unknown', heat: 'unknown', irrigation_rate: 4, storage_days: 2 }
const EMPTY_GRADE = { percent: '', bearing: '' }

function requestsLayout(objects, rules) {
  return objects.some(({ enabled }) => enabled) || rules.vehicle_count > 0
    || (rules.fill_open_space && rules.exclude_suggestions.length < SUGGESTED_TYPES.length)
}

function layoutRequest(plot, objects, rules, gateHint, redLine, infrastructure, neighbors) {
  return {
    boundary: plot.boundary,
    objects: objects.filter((item) => item.enabled)
      .map(({ type, width, length }) => ({ type, width: Number(width), length: Number(length) })),
    ...rules,
    min_spacing: Number(rules.min_spacing),
    setback: Number(rules.setback),
    gate_hint: gateHint,
    red_line: redLine,
    neighbors,
    infrastructure: { ...infrastructure, irrigation_rate: Number(infrastructure.irrigation_rate),
      storage_days: Number(infrastructure.storage_days) },
  }
}

function SiteSummary({ site, onUseAccess, adopted }) {
  if (!site) return <p className="site-status" role="status">Өндөржилт, ойролцоох замыг шалгаж байна…</p>
  const { terrain, access } = site
  return <details className="site-context">
    <summary>Газрын нөхцөл{terrain.status === 'available' ? ` · ${fmt.format(terrain.grade_pct)}% налуу` : ''}</summary>
    <p className="hint">{terrain.status === 'available' ? <>
      {terrain.downhill_deg != null && `${BEARINGS[Math.round(terrain.downhill_deg / 45) % 8]} зүг рүү намсана. `}
      Copernicus GLO-30 · 30 м нягтралтай тойм. Газрын хэмжилт, үерийн урсац, хөрсний даацыг нягтална.
    </> : 'Өндрийн мэдээлэл олдсонгүй. Газрын хэмжилт шаардлагатай.'}
      {' '}<a href="https://legalinfo.mn/mn/detail?lawId=210018" target="_blank" rel="noreferrer">БНбД 11-07-19</a></p>
    <section>
      <h3>Машины орц</h3>
      {access.status === 'candidate' ? <>
        <p><strong>{CARDINAL[access.side]} тал, {access.edge.join('–')} булангийн хооронд</strong></p>
        <p className="hint">
          <a href={access.road_url} target="_blank" rel="noreferrer">OSM-д тэмдэглэсэн зам</a> хүртэл {fmt.format(access.distance_m)} м шулуун зай.
          Гарц, нэвтрэх эрхийг газар дээр нягтална.
        </p>
        <button type="button" onClick={() => onUseAccess(access)} disabled={adopted}>
          {adopted ? 'Орцыг энэ талд автоматаар гаргасан' : 'Энэ талыг орцод сонгох'}
        </button>
      </> : <p className="hint">
        {access.status === 'unavailable' ? 'Замын мэдээлэл авах боломжгүй байна.' : 'Хилийн дагуу машинтай холбогдох боломжит тал илрээгүй.'}
        {' '}Орцын талыг мэдэж байвал доороос сонгоно уу.
      </p>}
    </section>
  </details>
}

function measuredTerrain({ percent, bearing }) {
  const grade = Number(percent)
  if (percent === '' || !Number.isFinite(grade) || grade < 0 || grade > 100) return null
  const suitability = [[4, 'preferred'], [9, 'suitable'], [12, 'unsuitable']].find(([limit]) => grade < limit)?.[1]
    ?? (grade <= 20 ? 'very_unsuitable' : 'above_range')
  return { grade_pct: grade, downhill_deg: bearing === '' ? null : Number(bearing), suitability, source: 'Гараар оруулсан' }
}

function initialTheme() {
  const saved = localStorage.getItem('ehashaa-theme')
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export default function App() {
  const [theme, setTheme] = useState(initialTheme)
  const [health, setHealth] = useState(null)
  const [healthError, setHealthError] = useState(null)
  const [page, setPage] = useState('home')
  const [plot, setPlot] = useState(null)
  const [site, setSite] = useState(null)
  const [adopted, setAdopted] = useState(false)
  const [useNeighbors, setUseNeighbors] = useState(true)
  const [trainingNote, setTrainingNote] = useState(null)
  const [objects, setObjects] = useState(DEFAULT_OBJECTS)
  const [rules, setRules] = useState({
    rules_mode: 'standard', street_side: 'top', street_kind: 'street', min_spacing: 2, setback: 1.5,
    vehicle_count: 1, fill_open_space: true, exclude_suggestions: [],
  })
  const [infrastructure, setInfrastructure] = useState(INITIAL_INFRASTRUCTURE)
  const [redLine, setRedLine] = useState(null)
  const [redDraft, setRedDraft] = useState(null)
  const [showRedLine, setShowRedLine] = useState(true)
  const [showZones, setShowZones] = useState(true)
  const [showSlope, setShowSlope] = useState(true)
  const [measuredGrade, setMeasuredGrade] = useState(EMPTY_GRADE)
  const [streetChosen, setStreetChosen] = useState(false)
  const [useAI, setUseAI] = useState(false)
  const [result, setResult] = useState(null)
  const [fit, setFit] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [view, setView] = useState('map')
  const [onImage, setOnImage] = useState(true)
  const [loading, setLoading] = useState(false)
  const [explaining, setExplaining] = useState(false)
  const [error, setError] = useState(null)
  const runId = useRef(0)
  const workspace = useRef(null)
  const objectControls = useRef(null)
  const waterSettings = useRef(null)
  const streetTouched = useRef(false) // the user picked the street side before OpenStreetMap answered
  const gateHint = adopted ? site?.access.point : null
  const neighbors = (useNeighbors && site?.neighbors) || NO_NEIGHBORS
  const invalidSize = objects.some(({ enabled, width, length }) => enabled && [width, length].some((value) =>
    !Number.isFinite(Number(value)) || Number(value) < 0.5 || Number(value) > 200))
  const invalidWater = Number(infrastructure.irrigation_rate) <= 0 || Number(infrastructure.irrigation_rate) > 40
    || !Number.isInteger(Number(infrastructure.storage_days)) || Number(infrastructure.storage_days) < 1
    || Number(infrastructure.storage_days) > 30

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('ehashaa-theme', theme)
  }, [theme])
  useEffect(() => { api.health().then(setHealth).catch((error) => setHealthError(error.message)) }, [])
  const imageUrl = plot?.image?.url
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl) }, [imageUrl])

  useEffect(() => {
    if (plot?.source !== 'coordinates') return
    let cancelled = false
    api.siteContext(plot.request)
      .then((data) => {
        if (cancelled) return
        clearResult() // plans made before the neighbours were known are out of date
        setSite(data)
        if (data.access.status === 'candidate' && !streetTouched.current) adoptAccess(data.access)
      })
      .catch(() => { if (!cancelled) setSite({ terrain: { status: 'unavailable' }, access: { status: 'unavailable' } }) })
    return () => { cancelled = true }
  }, [plot])

  useEffect(() => {
    if (!plot || !streetChosen || invalidSize || invalidWater) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api.fit(layoutRequest(plot, objects, rules, gateHint, redLine, infrastructure, neighbors), controller.signal)
        .then((data) => { if (!controller.signal.aborted) setFit({ data }) })
        .catch(() => { if (!controller.signal.aborted) setFit({ error: true }) })
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [plot, streetChosen, invalidSize, invalidWater, objects, rules, gateHint, redLine, infrastructure, neighbors])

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
    setRedLine(null)
    setRedDraft(null)
    setShowSlope(true)
    setMeasuredGrade(EMPTY_GRADE)
    setStreetChosen(value.source !== 'coordinates')
    streetTouched.current = false
    setTrainingNote(null)
    if (!value.drawn) setView((current) => value.lonlat ? current : current === 'map' ? '3d' : current)
    setPlot(value)
  }

  function drawRedLine(point) {
    if (!redDraft.length) {
      setRedDraft([point])
      return
    }
    if (Math.hypot(point[0] - redDraft[0][0], point[1] - redDraft[0][1]) < .1) return
    clearResult()
    setRedLine([redDraft[0], point])
    setRedDraft(null)
    setShowRedLine(true)
  }

  function changeRules(value) {
    const next = typeof value === 'function' ? value(rules) : value
    if (next.street_side !== rules.street_side) {
      setAdopted(false)
      setStreetChosen(true)
      streetTouched.current = true
    }
    clearResult()
    setRules(next)
  }

  function adoptAccess(access) {
    clearResult()
    setRules((current) => ({ ...current, street_side: access.side,
      street_kind: ACCESS_ROADS.includes(access.road_type) ? 'access' : 'street' }))
    setAdopted(true)
    setStreetChosen(true)
  }

  async function addTrainingPlot() {
    setTrainingNote('Хадгалж байна…')
    try {
      const { id, count } = await api.saveTrainingPlot(plot.request)
      setTrainingNote(`${id} хадгаллаа. Нийт ${count} хашаа.`)
    } catch (error) {
      setTrainingNote(error.message)
    }
  }

  function selectSize(type, { width, length }) {
    clearResult()
    setObjects((current) => replaceObject(current, { type, width, length, enabled: true }))
  }

  function resolveFit(nextObjects, nextRules = rules) {
    clearResult()
    setObjects(nextObjects)
    setRules(nextRules)
    if (requestsLayout(nextObjects, nextRules)) {
      void generate(nextObjects, nextRules, false)
    }
  }

  function excludeSuggestion(type) {
    const excluded = SUGGESTED_TYPES.includes(type) ? [...new Set([...rules.exclude_suggestions, type])] : rules.exclude_suggestions
    return { ...rules, exclude_suggestions: excluded }
  }

  function editObjectSize(type) {
    const input = objectControls.current?.querySelector(`[data-object-width="${type}"]`)
    const details = input?.closest('details')
    if (details) details.open = true
    input?.focus()
  }

  async function generate(nextObjects = objects, nextRules = rules, explainAI = useAI) {
    const id = ++runId.current
    setLoading(true)
    setError(null)
    try {
      const data = await api.generate(layoutRequest(plot, nextObjects, nextRules, gateHint, redLine, infrastructure, neighbors), false)
      if (id !== runId.current) return
      setResult(data)
      setSelectedId(data.layouts[0]?.id)
      setLoading(false)
      workspace.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      if (explainAI && health?.ai_provider) {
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
  const nothingSelected = !requestsLayout(objects, rules)
  const area = result?.land_area ?? plot?.area ?? fit?.data?.land_area
  const withToilet = objects.some((object) => object.enabled && object.type === 'toilet')
  const terrain = measuredTerrain(measuredGrade) ?? (site?.terrain.status === 'available' ? site.terrain : null)
  const slopeLabel = terrain && SLOPE_LABELS[terrain.suitability]
  const steep = terrain && terrain.grade_pct >= 9
  const visibleTerrain = showSlope ? terrain : null
  const visibleRedLine = showRedLine ? redLine : null
  const zones = plot ? result?.buildable_zones ?? fit?.data?.buildable_zones ?? null : DEMO_ZONES
  const visibleZones = showZones ? zones : null
  const hasZones = Boolean(zones?.house?.length)

  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="brand" onClick={() => setPage('home')} aria-label="eHashaa нүүр хуудас">
          <span className="brand-mark" aria-hidden="true" /><strong>eHashaa</strong></button>
        <nav aria-label="Үндсэн цэс">
          <button className={page === 'home' ? 'current' : ''} aria-current={page === 'home' ? 'page' : undefined}
            onClick={() => setPage('home')}>Танилцуулга</button>
          <button className={page === 'plan' ? 'current' : ''} aria-current={page === 'plan' ? 'page' : undefined}
            onClick={() => setPage('plan')}>Төлөвлөлт</button>
          <button className={page === 'rules' ? 'current' : ''} aria-current={page === 'rules' ? 'page' : undefined}
            onClick={() => setPage('rules')}>Норм дүрэм</button>
          {health?.labeling && <button className={page === 'rating' ? 'current' : ''} aria-current={page === 'rating' ? 'page' : undefined}
            onClick={() => setPage('rating')}>Үнэлгээ</button>}
        </nav>
        <div className="topbar-end">
          <span className={healthError ? 'connection offline' : 'connection'}>
            <i aria-hidden="true" />{healthError ? 'Холболт тасарсан' : health ? 'Холбогдсон' : 'Холбож байна'}
          </span>
          <button type="button" className="theme-toggle" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Цайвар горим руу шилжих' : 'Бараан горим руу шилжих'}
            title={theme === 'dark' ? 'Цайвар горим' : 'Бараан горим'}>{theme === 'dark' ? '☀' : '☾'}</button>
        </div>
      </header>

      {page === 'home' ? <Landing onStart={() => { setPage('plan'); window.scrollTo(0, 0) }}
        onRules={() => { setPage('rules'); window.scrollTo(0, 0) }} />
      : page === 'plan' ? <>
        <div className="page-heading">
          <h1>Хашааны төлөвлөлт</h1>
        </div>
        <main className="workbench">
          <aside className="panel controls-panel">
            <section className="control-section">
              <h2>Газрын хил</h2>
              <LandInput onPlot={choosePlot} plot={plot} onOpenMap={() => setView('map')} />
              {plot && <p className="plot-selected"><strong>{plot.name}</strong>{area !== undefined && <> · {fmt.format(area)} м²</>}</p>}
              {realPlot && <SiteSummary site={site} onUseAccess={adoptAccess} adopted={adopted} />}
              {plot && <details className="advanced-rules">
                <summary>Хэмжсэн налуу оруулах</summary>
                <div className="row">
                  <label>Налуу (%)<input type="number" min="0" max="100" step="0.1" value={measuredGrade.percent}
                    onChange={(event) => setMeasuredGrade({ ...measuredGrade, percent: event.target.value })} /></label>
                  <label>Намсах чиглэл<select value={measuredGrade.bearing}
                    onChange={(event) => setMeasuredGrade({ ...measuredGrade, bearing: event.target.value })}>
                    <option value="">Тодорхойгүй</option>
                    {BEARINGS.map((name, index) => <option key={name} value={index * 45}>{name}</option>)}
                  </select></label>
                </div>
              </details>}
            </section>

            <section className="control-section" ref={objectControls}>
              <h2>Байрлуулах зүйлс</h2>
              <ObjectSelector objects={objects} setObjects={(value) => { clearResult(); setObjects(value) }}
                rules={rules} setRules={changeRules}
                realPlot={realPlot} streetChosen={streetChosen}
                onStreetChosen={() => { streetTouched.current = true; setStreetChosen(true) }} />
              <InfrastructureInputs settingsRef={waterSettings} value={infrastructure} onChange={(value) => { clearResult(); setInfrastructure(value) }}
                irrigated={objects.some(({ enabled, type }) => enabled && ['garden', 'greenhouse'].includes(type))} />
              {invalidWater && <p className="error">Усалгааны орц 0–40 л/м²/өдөр, нөөц 1–30 бүтэн өдөр байна.</p>}
              {withToilet && <details className="advanced-rules"><summary>Жорлонгийн зай</summary><p className="hint">
                Сууц, гэрээс 8 м, бүхээгийн эргэн тойронд 0.5 м хаяавч тооцно. Гаднах худаг, хөрш, үерийн урсацыг нягтална.
                {' '}<a href={fit?.data?.toilet_source_url ?? 'https://baigal.gs.gov.mn/wp-content/uploads/2023/06/MNS-5924-FULL.pdf#page=10'}
                  target="_blank" rel="noreferrer">MNS 5924:2015, Хүснэгт 2</a>
              </p></details>}
              {plot && streetChosen && !invalidWater && <details className="advanced-rules"><summary>Багтах хэмжээ</summary>
                <FitPanel fit={fit} invalidSize={invalidSize} rules={rules} objects={objects} onSize={selectSize} />
              </details>}
            </section>

            <div className="generate-section">
              {health?.ai_provider && <label className="check">
                <input type="checkbox" checked={useAI} onChange={(event) => setUseAI(event.target.checked)} />
                Саналыг {AI_NAMES[health.ai_provider]}-аар тайлбарлуулах
              </label>}
              <button className="primary big" onClick={() => generate()}
                disabled={!plot || !!redDraft || loading || invalidSize || invalidWater || nothingSelected || (realPlot && !streetChosen)}>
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
                  <h2>{selected ? `Хувилбар ${selected.id}` : plot ? 'Газрын зураг' : view === 'map' ? 'Хашаагаа олж зурна уу' : 'Жишээ төлөвлөлт'}</h2>
                  <p>{selected?.strategy_label || (plot ? plot.name : view === 'map' ? 'Хиймэл дагуулын зураг' : 'Байшин, гараж, худагтай 20 × 35 м хашаа')}</p>
                </div>
                <div className="view-switch" aria-label="Дүрслэлийн хэлбэр">
                  <button className={view === 'map' ? 'active' : ''} disabled={!!redDraft} onClick={() => setView('map')}>Газрын зураг</button>
                  <button className={view === '3d' ? 'active' : ''} disabled={!!redDraft} onClick={() => setView('3d')}>3D</button>
                  <button className={view === '2d' ? 'active' : ''} onClick={() => setView('2d')}>Дээрээс</button>
                </div>
              </div>
              {terrain && <div className={`terrain-banner${steep ? ' steep' : ''}`} role="status">
                <strong>{fmt.format(terrain.grade_pct)}% налуу · {slopeLabel}</strong>
                <span>{terrain.resolution_m ? `${terrain.source} · 30 м тойм` : terrain.source}</span>
                <a href="https://uds.ub.gov.mn/standard-one?id=7" target="_blank" rel="noreferrer">UCS 1105B §4.10</a>
              </div>}
              {redDraft && <div className="map-tools" role="status">
                {redDraft.length ? 'Шугамын төгсгөлийг зурагт дарна уу.' : 'Батлагдсан зурагт байгаа улаан шугамын эхлэлийг дарна уу.'}
                <button type="button" onClick={() => setRedDraft(null)}>Болих</button>
              </div>}
              {view === 'map' ? (
                <Suspense fallback={<div className="scene-loading">Газрын зураг ачаалж байна…</div>}>
                  <MapDraw plot={plot} objects={selected?.objects ?? NO_OBJECTS} gates={plot ? gates : NO_GATES}
                    neighbors={neighbors} onPlot={choosePlot} />
                </Suspense>
              ) : view === '3d' ? (
                <Suspense fallback={<div className="scene-loading">Зураг ачаалж байна…</div>}>
                  <PlotScene boundary={sceneBoundary} objects={sceneObjects} streetSide={streetSide}
                    gate={gate} gates={gates} showStreet={!realPlot} terrain={visibleTerrain} redLine={visibleRedLine}
                    zones={visibleZones} neighbors={neighbors} />
                </Suspense>
              ) : (
                <div className="top-view">
                  <LayoutView boundary={sceneBoundary} objects={sceneObjects} streetSide={streetSide}
                    gate={gate} gates={gates} showStreet={!realPlot} showEdges terrain={visibleTerrain} redLine={visibleRedLine}
                    neighbors={neighbors} zones={visibleZones} draftPoint={redDraft?.[0]} onPick={redDraft && drawRedLine}
                    image={onImage ? plot?.image : null} height="100%" />
                </div>
              )}
              <div className="viewer-footer">
                <div className="scene-legend">
                  {(view === 'map' && !plot ? NO_OBJECTS : sceneObjects).filter((object) => object.placed).map((object, i) => (
                    <span key={`${object.type}-${i}`} title={object.suggested ? 'Сул зайд санал болгосон' : undefined}>
                      {view === '2d' && <b>{i + 1}</b>}<i style={{ background: TYPE_INFO[object.type].color }} />
                      {TYPE_INFO[object.type].label}{object.vehicles ? ` · ${object.vehicles}` : ''}
                    </span>
                  ))}
                  {(view === 'map' && !plot ? NO_GATES : gates).map(({ kind, width_m }) => <span key={kind}>
                    <i style={{ background: GATE_INFO[kind].color }} />{GATE_INFO[kind].label} · {fmt.format(width_m)} м
                  </span>)}
                  {gate && <span><i className="gate-swatch" />Боломжит орц</span>}
                  {view !== 'map' && visibleZones?.house?.length > 0 && <span title="Байшин, гэрийг хашаанаас 3 м, гудамжнаас 3–5 м зайтай барина (R1, R3)">
                    <i className="setback-swatch" />Барилга барих хязгаар</span>}
                </div>
                {area !== undefined && <span className="area-label">{fmt.format(area)} м²</span>}
              </div>
              {plot && <div className="map-tools">
                {hasZones && view !== 'map' && <label className="check"><input type="checkbox" checked={showZones}
                  onChange={(event) => setShowZones(event.target.checked)} />Барих хязгаар</label>}
                {view === '2d' && plot.image && <label className="check"><input type="checkbox"
                  checked={onImage} onChange={(event) => setOnImage(event.target.checked)} />Эх зураг</label>}
                {terrain && <label className="check"><input type="checkbox" checked={showSlope}
                  onChange={(event) => setShowSlope(event.target.checked)} />Налуу</label>}
                {redLine && <label className="check"><input type="checkbox" checked={showRedLine}
                  onChange={(event) => setShowRedLine(event.target.checked)} />Улаан шугам</label>}
                {site?.neighbors?.length > 0 && <label className="check"><input type="checkbox" checked={useNeighbors}
                  onChange={(event) => { clearResult(); setUseNeighbors(event.target.checked) }} />
                  Хөршийн {site.neighbors.length} барилгыг тооцох (R11)</label>}
                {health?.labeling && plot.drawn && <button type="button" onClick={addTrainingPlot}
                  disabled={!!trainingNote}>Сургалтын хашаанд нэмэх</button>}
                {trainingNote && <span role="status">{trainingNote}</span>}
                {!redDraft && <button type="button" onClick={() => { setView('2d'); setRedDraft([]) }}>
                  {redLine ? 'Улаан шугам засах' : '+ Улаан шугам тэмдэглэх'}
                </button>}
                {redLine && !redDraft && <button type="button" onClick={() => { clearResult(); setRedLine(null) }}>Шугам арилгах</button>}
              </div>}
            </div>

            {result && selected && <div className="result-panels">
              <div className="alternatives" aria-label="Төлөвлөлтийн хувилбарууд">
                {result.layouts.map((layout) => (
                  <button key={layout.id} className={layout.id === selected.id ? 'selected' : ''}
                    aria-pressed={layout.id === selected.id} onClick={() => setSelectedId(layout.id)}>
                    <strong>Хувилбар {layout.id}</strong>
                    <span>{layout.ml_score != null ? `ML оноо ${fmt.format(layout.ml_score)} / 5` : `Дүрмийн оноо ${fmt.format(layout.rule_score)} / 100`}</span>
                    <span>{fmt.format(layout.metrics.green_area)} м² ногоон талбай</span>
                  </button>
                ))}
              </div>
              <div className="result-detail panel">
                <p className="hint">{result.ranking_note} {fmt.format(result.optimization.generations)} үеийн турш{' '}
                  {fmt.format(result.optimization.evaluated)} хувилбар үүсгэж, хатуу дүрэм зөрчсөн {fmt.format(result.optimization.rejected)}-г хассан.</p>
                <dl className="metrics">
                  <div><dt>Барилга</dt><dd>{fmt.format(selected.metrics.building_area)} м²</dd></div>
                  <div><dt>Зүлэг</dt><dd>{fmt.format(selected.metrics.green_area)} м²</dd></div>
                  <div><dt>Зогсоол</dt><dd>{selected.metrics.parking_spaces ?? 0} / {result.vehicle_count}</dd></div>
                  {selected.metrics.requested_count > 0 && <div><dt>Багтсан зүйлс</dt><dd>{selected.metrics.placed_count} / {selected.metrics.requested_count}</dd></div>}
                  {selected.metrics.suggested_count > 0 && <div><dt>Сул зайд нэмсэн</dt><dd>{selected.metrics.suggested_count}</dd></div>}
                </dl>
                <FitIssues objects={selected.objects} fit={fit?.data} options={objects}
                  onResize={(type, size) => resolveFit(replaceObject(objects, { ...size, type, enabled: true }))}
                  onEditSize={editObjectSize}
                  onRemove={(type) => resolveFit(objects.map((item) => item.type === type ? { ...item, enabled: false } : item), excludeSuggestion(type))}
                  onVehicles={(count) => resolveFit(objects, { ...rules, vehicle_count: count })}
                  onExclude={(type) => resolveFit(objects, excludeSuggestion(type))}
                  onConfigureWater={() => { if (waterSettings.current) { waterSettings.current.open = true; waterSettings.current.scrollIntoView({ block: 'center' }) } }} />
                <InfrastructureResult data={selected.infrastructure} objects={selected.objects} />
                <details><summary>Нормын шалгалт · {selected.compliance_summary.failed} зөрчил</summary>
                  <CompliancePanel items={selected.compliance} summary={selected.compliance_summary} />
                </details>
                <details><summary>Саналын тайлбар</summary>
                  <ExplanationPanel explanation={selected.explanation} loading={explaining} />
                  <ul className="assumptions">{result.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
                </details>
                <details><summary>Хувилбаруудыг харьцуулах</summary><ResultsTable layouts={result.layouts} /></details>
              </div>
            </div>}
          </section>
        </main>
      </> : page === 'rating' ? <main className="reference-page">
        <div className="page-heading"><h1>Хувилбар үнэлэх</h1><p>Таны 1–5 оноогоор ML загвар сурна.</p></div>
        <section className="panel"><Suspense fallback={<p>Ачаалж байна…</p>}><RatingPage /></Suspense></section>
      </main> : <main className="reference-page">
        <div className="page-heading"><h1>Норм дүрэм</h1><p>Төлөвлөлтийн эх сурвалж, заалтуудыг хайх.</p></div>
        <section className="panel"><RulesAsk /></section>
      </main>}
    </div>
  )
}
