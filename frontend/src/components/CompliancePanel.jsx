// Mongolian norm check results for one layout (from backend app/compliance.py).
import { useState } from 'react'
import { STATUS_INFO } from '../constants'

export default function CompliancePanel({ items, summary }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="compliance">
      <button className="link" onClick={() => setOpen(!open)}>
        Норм дүрэм: ✅ {summary.passed} · ❌ {summary.failed} · ➖ {summary.not_checked} {open ? '▲' : '▼'}
      </button>
      {open && (
        <table>
          <tbody>
            {items.map((c) => (
              <tr key={c.rule_id} className={c.status}>
                <td title={STATUS_INFO[c.status].label}>{STATUS_INFO[c.status].icon}</td>
                <td>
                  <b>{c.rule_id}</b> {c.title}
                  <div className="src">{c.source}</div>
                </td>
                <td className="nowrap">
                  {c.actual}
                  <div className="src">{c.requirement}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
