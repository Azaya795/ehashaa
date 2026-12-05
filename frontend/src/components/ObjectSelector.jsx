// Step 2: choose which objects to place and their approximate size.
import { TYPE_INFO } from '../constants'

export default function ObjectSelector({ objects, setObjects, rules, setRules }) {
  const update = (i, field, value) =>
    setObjects(objects.map((o, j) => (j === i ? { ...o, [field]: value } : o)))

  return (
    <div>
      <table className="objects-table">
        <thead>
          <tr><th></th><th>Объект</th><th>Өргөн (м)</th><th>Урт (м)</th></tr>
        </thead>
        <tbody>
          {objects.map((o, i) => (
            <tr key={o.type}>
              <td><input type="checkbox" checked={o.enabled} onChange={(e) => update(i, 'enabled', e.target.checked)} /></td>
              <td><span className="swatch" style={{ background: TYPE_INFO[o.type].color }} />{TYPE_INFO[o.type].label}</td>
              <td><input type="number" min="1" step="0.5" value={o.width} disabled={!o.enabled} onChange={(e) => update(i, 'width', e.target.value)} /></td>
              <td><input type="number" min="1" step="0.5" value={o.length} disabled={!o.enabled} onChange={(e) => update(i, 'length', e.target.value)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <label>
          Объект хоорондын зай (м)
          <input type="number" min="0" step="0.5" value={rules.min_spacing} onChange={(e) => setRules({ ...rules, min_spacing: e.target.value })} />
        </label>
        <label>
          Хашаанаас зай (м)
          <input type="number" min="0" step="0.5" value={rules.setback} onChange={(e) => setRules({ ...rules, setback: e.target.value })} />
        </label>
      </div>
    </div>
  )
}
