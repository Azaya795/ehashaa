// Step 2: choose which objects to place, their size, the street side and the rule set.
import { HOUSE_PRESETS, STREET_SIDES, TYPE_INFO } from '../constants'

export default function ObjectSelector({ objects, setObjects, rules, setRules }) {
  const update = (i, field, value) =>
    setObjects(objects.map((o, j) => (j === i ? { ...o, [field]: value } : o)))
  const setHouse = (p) =>
    setObjects(objects.map((o) => (o.type === 'house' ? { ...o, enabled: true, width: p.width, length: p.length } : o)))
  const set = (field, value) => setRules({ ...rules, [field]: value })
  const standard = rules.rules_mode === 'standard'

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
      <div className="presets">
        <span className="hint">Жишиг байшин (UCS 1101C):</span>
        {HOUSE_PRESETS.map((p) => <button key={p.label} className="chip" onClick={() => setHouse(p)}>{p.label}</button>)}
      </div>

      <div className="row">
        <label>
          Гудамж аль талд вэ?
          <select value={rules.street_side} onChange={(e) => set('street_side', e.target.value)}>
            {STREET_SIDES.map((s) => <option key={s.value} value={s.value}>{s.label} тал</option>)}
          </select>
        </label>
        <label>
          Гудамжны төрөл
          <select value={rules.street_kind} onChange={(e) => set('street_kind', e.target.value)}>
            <option value="street">Гудамж (байшин ≥5 м)</option>
            <option value="access">Нэвтрэх зам (байшин ≥3 м)</option>
          </select>
        </label>
      </div>

      <label className="check">
        <input type="checkbox" checked={standard} onChange={(e) => set('rules_mode', e.target.checked ? 'standard' : 'custom')} />
        Монгол Улсын норм дүрмийг мөрдөх (UCS 1105B:2023, БД 30-101-05)
      </label>
      {standard ? (
        <p className="hint">
          Гудамжны хилээс байшин/гараж ≥5 м, хөршийн хилээс байшин ≥3 м, гараж ≥1 м, байшин–гараж ≥6 м.
          Ногоон талбайг газрын 30% хүртэл автоматаар томруулна. Улаан тасархай шугам = байшин барих бүс.
        </p>
      ) : (
        <p className="hint">Өөрийн тохиргоо: бүх хилээс ижил зай. Үр дүнг нормоор тусад нь шалгана.</p>
      )}
      <div className="row">
        <label>
          Объект хоорондын зай (м)
          <input type="number" min="0" step="0.5" value={rules.min_spacing} onChange={(e) => set('min_spacing', e.target.value)} />
        </label>
        {!standard && (
          <label>
            Хашаанаас зай (м)
            <input type="number" min="0" step="0.5" value={rules.setback} onChange={(e) => set('setback', e.target.value)} />
          </label>
        )}
      </div>
    </div>
  )
}
