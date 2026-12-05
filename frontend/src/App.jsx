import { useEffect, useState } from 'react'
import { api } from './api'
import ExplanationPanel from './components/ExplanationPanel'
import LandInput from './components/LandInput'
import LayoutView from './components/LayoutView'
import ObjectSelector from './components/ObjectSelector'
import { DEFAULT_OBJECTS, TYPE_INFO } from './constants'
import ResultsTable from './components/ResultsTable'

export default function App() {
  const [health, setHealth] = useState(null)
  const [healthError, setHealthError] = useState(null)
  const [plot, setPlot] = useState(null)
  const [objects, setObjects] = useState(DEFAULT_OBJECTS)
  const [rules, setRules] = useState({ min_spacing: 2, setback: 1.5 })
  const [useGemini, setUseGemini] = useState(false)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    api.health().then(setHealth).catch((e) => setHealthError(e.message))
  }, [])

  function choosePlot(p) {
    setPlot(p)
    setResult(null)
  }

  async function generate() {
    setLoading(true)
    setError(null)
    try {
      const body = {
        boundary: plot.boundary,
        objects: objects
          .filter((o) => o.enabled)
          .map((o) => ({ type: o.type, width: Number(o.width), length: Number(o.length) })),
        min_spacing: Number(rules.min_spacing),
        setback: Number(rules.setback),
      }
      setResult(await api.generate(body, useGemini))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const nothingSelected = !objects.some((o) => o.enabled)

  return (
    <div className="app">
      <header>
        <h1>SmartPlot AI</h1>
        <p>Газрын 2D төлөвлөлтийн хувилбар үүсгэх систем</p>
        <div className="status">
          {healthError && <span className="badge bad">Backend холбогдоогүй</span>}
          {health && <span className="badge good">Backend холбогдсон ✅</span>}
          {health && (
            <span className={`badge ${health.ml_model.available ? 'good' : 'warn'}`}>
              {health.ml_model.available ? `ML model: ${health.ml_model.n_layouts} layout-оор сургасан` : 'ML model: сургагдаагүй'}
            </span>
          )}
          {health && (
            <span className={`badge ${health.gemini_configured ? 'good' : 'warn'}`}>
              Gemini: {health.gemini_configured ? 'тохируулсан' : 'тохируулаагүй (template ашиглана)'}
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
              <LayoutView boundary={plot.boundary} showEdges height={260} />
            </div>
          )}

          <h2>2. Объект сонгох</h2>
          <ObjectSelector objects={objects} setObjects={setObjects} rules={rules} setRules={setRules} />

          <h2>3. Хувилбар үүсгэх</h2>
          <label className="check">
            <input type="checkbox" checked={useGemini} disabled={!health?.gemini_configured}
              onChange={(e) => setUseGemini(e.target.checked)} />
            Gemini AI-аар тайлбарлуулах {!health?.gemini_configured && '(API key тохируулаагүй)'}
          </label>
          <button className="primary big" onClick={generate} disabled={!plot || loading || nothingSelected}>
            {loading ? 'Үүсгэж байна…' : 'Layout хувилбар үүсгэх'}
          </button>
          {!plot && <p className="hint">Эхлээд газраа оруулна уу.</p>}
          {error && <p className="error">{error}</p>}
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
                <p className="hint">{result.ranking_note}</p>
              </div>

              {plot?.imageUrl && (
                <div className="card original">
                  <h3>Эх зураг</h3>
                  <img src={plot.imageUrl} alt="Uploaded land plot" />
                </div>
              )}

              <div className="cards">
                {result.layouts.map((l) => (
                  <div key={l.id} className={`card ${l.rank === 1 ? 'best' : ''}`}>
                    <div className="card-head">
                      <h3>Хувилбар {l.id} {l.rank === 1 && '⭐ Шилдэг'}</h3>
                      <span>#{l.rank}</span>
                    </div>
                    <p className="hint">{l.strategy_label}</p>
                    <LayoutView boundary={result.boundary} objects={l.objects} />
                    <div className="scores">
                      <span>ML: <b>{l.ml_score ?? '—'}</b>/5</span>
                      <span>Дүрэм: <b>{l.rule_score}</b>/100</span>
                      <span>Ашиглалт: <b>{l.metrics.utilization_pct}%</b></span>
                    </div>
                    {l.objects.filter((o) => !o.placed).map((o) => (
                      <p key={o.type} className="error small">⚠ {TYPE_INFO[o.type].label}: {o.note}</p>
                    ))}
                    <ExplanationPanel explanation={l.explanation} />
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
        Layout үүсгэлт: geometry/дүрэмд суурилсан алгоритм · Үнэлгээ: RandomForest (сургасан бол) · Тайлбар: Gemini эсвэл template
      </footer>
    </div>
  )
}
