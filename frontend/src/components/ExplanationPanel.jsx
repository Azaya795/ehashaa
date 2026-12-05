// Shows the explanation and ALWAYS says where it came from.
import { AI_NAMES } from '../constants'

function List({ title, items, cls }) {
  if (!items?.length) return null
  return (
    <div className={`exp-list ${cls}`}>
      <b>{title}</b>
      <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  )
}

export default function ExplanationPanel({ explanation, loading }) {
  if (!explanation) return null
  const isAI = explanation.source !== 'template'
  return (
    <div className="explanation">
      <span className={`badge ${isAI ? 'ai' : 'template'}`}>
        {isAI ? `🤖 ${AI_NAMES[explanation.source]} AI тайлбар (норм дүрэмд тулгуурласан)` : '📋 Template тайлбар (AI биш, дүрэмд суурилсан)'}
      </span>
      {loading && <span className="badge warn">AI тайлбар бичиж байна…</span>}
      <p>{explanation.text}</p>
      <List title="Давуу тал" items={explanation.pros} cls="pros" />
      <List title="Сул тал" items={explanation.cons} cls="cons" />
      <List title="Зөвлөмж" items={explanation.suggestions} cls="tips" />
    </div>
  )
}
