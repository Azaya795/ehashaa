// "Ask the regulations": answers come from the durem/ PDFs (search + AI, with citations).
import { useState } from 'react'
import { api } from '../api'
import { AI_NAMES } from '../constants'

const EXAMPLES = [
  'Байшинг гудамжны улаан шугамаас хэдэн метрт барих вэ?',
  'Гараж хөршийн хилээс хэдэн метр зайтай байх ёстой вэ?',
  'Нүхэн жорлонг хаана байрлуулах вэ?',
]

export default function RulesAsk() {
  const [question, setQuestion] = useState('')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  async function ask(q) {
    const text = (q ?? question).trim()
    if (text.length < 3) return
    setQuestion(text)
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      setResult(await api.askRules(text))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="rules-ask">
      <div className="row">
        <input className="grow" value={question} placeholder="Норм дүрмийн талаар асуух…"
          onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ask()} />
        <button className="primary" onClick={() => ask()} disabled={loading}>{loading ? 'Хайж байна…' : 'Асуух'}</button>
      </div>
      <div className="examples">
        {EXAMPLES.map((q) => <button key={q} className="chip" onClick={() => ask(q)}>{q}</button>)}
      </div>
      {error && <p className="error">{error}</p>}
      {result && (
        <div className="answer">
          {result.answer ? (
            <>
              <span className="badge ai">🤖 {AI_NAMES[result.source]} · зөвхөн доорх эх сурвалжаас</span>
              <p className="pre">{result.answer}</p>
            </>
          ) : (
            <p className="hint">{result.note}</p>
          )}
          {result.sources.length > 0 && (
            <details open={!result.answer}>
              <summary>Эх сурвалж ({result.sources.length})</summary>
              <ol>
                {result.sources.map((s) => (
                  <li key={s.n}><b>[{s.n}] {s.doc}, х.{s.page}</b><div className="src">{s.excerpt}…</div></li>
                ))}
              </ol>
            </details>
          )}
        </div>
      )}
    </div>
  )
}
