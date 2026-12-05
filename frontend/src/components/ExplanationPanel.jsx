// Shows the explanation and ALWAYS says where it came from.
export default function ExplanationPanel({ explanation }) {
  if (!explanation) return null
  const isAI = explanation.source === 'gemini'
  return (
    <div className="explanation">
      <span className={`badge ${isAI ? 'ai' : 'template'}`}>
        {isAI ? '🤖 Gemini AI тайлбар' : '📋 Template тайлбар (AI биш, дүрэмд суурилсан)'}
      </span>
      <p>{explanation.text}</p>
    </div>
  )
}
