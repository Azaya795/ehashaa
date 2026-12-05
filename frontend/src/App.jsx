import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import CompliancePanel from './components/CompliancePanel'
import ExplanationPanel from './components/ExplanationPanel'
import LandInput from './components/LandInput'
import LayoutView from './components/LayoutView'
import ObjectSelector from './components/ObjectSelector'
import ResultsTable from './components/ResultsTable'
import RulesAsk from './components/RulesAsk'
import { AI_NAMES, DEFAULT_OBJECTS, TYPE_INFO } from './constants'

export default function App() {
  const [health, setHealth] = useState(null)
  const [healthError, setHealthError] = useState(null)
  const [plot, setPlot] = useState(null)
  const [objects, setObjects] = useState(DEFAULT_OBJECTS)
  const [rules, setRules] = useState({
    rules_mode: 'standard', street_side: 'top', street_kind: 'street', min_spacing: 2, setback: 1.5,
  })
  const [useAI, setUseAI] = useState(true)
  const [onImage, setOnImage] = useState(true)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [explaining, setExplaining] = useState(false)
  const [error, setError] = useState(null)
  const runId = useRef(0) // ignores late AI answers from an older run

  useEffect(() => {
    api.health().then(setHealth).catch((e) => setHealthError(e.message))
  }, [])

  function choosePlot(p) {
    setPlot(p)
    setResult(null)
  }

  async function generate() {
    const id = ++runId.current
    setLoading(true)
    setError(null)
    try {
      const body = {
        boundary: plot.boundary,
        objects: objects
          .filter((o) => o.enabled)
          .map((o) => ({ type: o.type, width: Number(o.width), length: Number(o.length) })),
        rules_mode: rules.rules_mode,
        street_side: rules.street_side,
        street_kind: rules.street_kind,
        min_spacing: Number(rules.min_spacing),
        setback: Number(rules.setback),
      }
      // 1) Fast: layouts + norm checks + template explanation (under a second)
      const data = await api.generate(body, false)
      if (id !== runId.current) return
      setResult(data)
      setLoading(false)

      // 2) Slow: AI explanation grounded in the norms (~20-40 s), replaces the template text
      if (useAI && health?.ai_provider) {
        setExplaining(true)
        const ai = await api.explain(data)
        if (id !== runId.current) return
        setResult({
          ...data,
          overall: ai.overall,
          layouts: data.layouts.map((l) => ({ ...l, explanation: ai.explanations[l.id] ?? l.explanation })),
        })
      }
    } catch (e) {
      if (id === runId.current) setError(e.message)
    } finally {
      if (id === runId.current) {
        setLoading(false)
        setExplaining(false)
      }
    }
  }

  const nothingSelected = !objects.some((o) => o.enabled)
  const image = onImage ? plot?.image : null

  return (
    <div className="app">
      <header>
        <h1>SmartPlot AI</h1>
        <p>Газрын 2D төлөвлөлтийн хувилбар үүсгэх систем · Монгол Улсын норм дүрэмд нийцүүлсэн</p>
        <div className="status">
          {healthError && <span className="badge bad">Backend холбогдоогүй</span>}
          {health && <span className="badge good">Backend холбогдсон ✅</span>}
          {health && (
            <span className={`badge ${health.ml_model.available ? 'good' : 'warn'}`}>
              {health.ml_model.available ? `ML model: ${health.ml_model.n_layouts} layout-оор сургасан` : 'ML model: сургагдаагүй'}
            </span>
          )}
          {health && (
            <span className={`badge ${health.ai_provider ? 'good' : 'warn'}`}>
              AI тайлбар: {health.ai_provider ? AI_NAMES[health.ai_provider] : 'тохируулаагүй (template ашиглана)'}
            </span>
          )}
          {health && (
            <span className={`badge ${health.regulations_index.available ? 'good' : 'warn'}`}>
              {health.regulations_index.available
                ? `Норм дүрмийн сан: ${health.regulations_index.documents.length} баримт`
                : 'Норм дүрмийн сан: бэлдээгүй'}
            </span>
          )}
        </div>
        {healthError && <p className="error">{healthError}</p>}
      </header>

      <main>
        <section className="panel">
          <h2>1. Газар оруулах</h2>
          <LandInput onPlot={choosePlot} />
          {plot && (
            <div className="preview">
              <h3>{plot.name}</h3>
              <LayoutView boundary={plot.boundary} streetSide={rules.street_side} image={plot.image}
                showEdges height={260} />
            </div>
          )}

          <h2>2. Объект ба дүрэм</h2>
          <ObjectSelector objects={objects} setObjects={setObjects} rules={rules} setRules={setRules} />

          <h2>3. Хувилбар үүсгэх</h2>
          <label className="check">
            <input type="checkbox" checked={useAI && !!health?.ai_provider} disabled={!health?.ai_provider}
              onChange={(e) => setUseAI(e.target.checked)} />
            {health?.ai_provider
              ? `${AI_NAMES[health.ai_provider]} AI-аар норм дүрэмд тулгуурлан тайлбарлуулах`
              : 'AI-аар тайлбарлуулах (API key тохируулаагүй)'}
          </label>
          <button className="primary big" onClick={generate} disabled={!plot || loading || nothingSelected}>
            {loading ? 'Үүсгэж байна…' : 'Layout хувилбар үүсгэх'}
          </button>
          {!plot && <p className="hint">Эхлээд газраа оруулна уу.</p>}
          {error && <p className="error">{error}</p>}

          <h2>Норм дүрмээс асуух</h2>
          <RulesAsk />
        </section>

        <section className="results">
          {!result && (
            <div className="empty">Газар болон объектоо сонгоод "Layout хувилбар үүсгэх" товчийг дарна уу.</div>
          )}
          {result && (
            <>
              <div className="summary">
                <strong>Газрын талбай: {result.land_area} м²</strong>
                <span className={`badge ${result.ranking_method === 'ml_model' ? 'good' : 'warn'}`}>
                  {result.ranking_method === 'ml_model' ? 'Эрэмбэ: ML model' : 'Эрэмбэ: дүрэмд суурилсан'}
                </span>
                {plot?.image && (
                  <label className="check">
                    <input type="checkbox" checked={onImage} onChange={(e) => setOnImage(e.target.checked)} />
                    Кадастрын зураг дээр харуулах
                  </label>
                )}
                <p className="hint">{result.ranking_note}</p>
                <div className={`overall ${result.overall.source}`}>
                  <span className={`badge ${result.overall.source === 'template' ? 'template' : 'ai'}`}>
                    {result.overall.source === 'template' ? '📋 Дүгнэлт (template)' : `🤖 ${AI_NAMES[result.overall.source]} дүгнэлт`}
                  </span>
                  {explaining && <span className="badge warn">AI норм дүрмийг уншиж дүгнэж байна (~30 сек)…</span>}
                  <p>{result.overall.text}</p>
                </div>
                <details className="assumptions">
                  <summary>Тооцооны таамаглал</summary>
                  <ul>{result.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
                </details>
              </div>

              <div className="cards">
                {result.layouts.map((l) => (
                  <div key={l.id} className={`card ${l.rank === 1 ? 'best' : ''}`}>
                    <div className="card-head">
                      <h3>Хувилбар {l.id} {l.rank === 1 && '⭐ Шилдэг'}</h3>
                      <span>#{l.rank}</span>
                    </div>
                    <p className="hint">{l.strategy_label}</p>
                    <LayoutView boundary={result.boundary} objects={l.objects} streetSide={result.street_side}
                      zones={result.buildable_zones} image={image} />
                    <div className="scores">
                      <span>ML: <b>{l.ml_score ?? '—'}</b>/5</span>
                      <span>Дүрэм: <b>{l.rule_score}</b>/100</span>
                      <span>Ашиглалт: <b>{l.metrics.utilization_pct}%</b></span>
                    </div>
                    {l.objects.filter((o) => !o.placed).map((o) => (
                      <p key={o.type} className="error small">⚠ {TYPE_INFO[o.type].label}: {o.note}</p>
                    ))}
                    <CompliancePanel items={l.compliance} summary={l.compliance_summary} />
                    <ExplanationPanel explanation={l.explanation} loading={explaining} />
                  </div>
                ))}
              </div>

              <h2>Харьцуулалт</h2>
              <ResultsTable layouts={result.layouts} />
            </>
          )}
        </section>
      </main>
      <footer>
        Layout үүсгэлт: geometry/дүрэмд суурилсан алгоритм · Норм: UCS 1105B:2023, БД 30-101-05, БНбД 30-01-24 ·
        Үнэлгээ: RandomForest (сургасан бол) · Тайлбар: Claude / Gemini эсвэл template
      </footer>
    </div>
  )
}
