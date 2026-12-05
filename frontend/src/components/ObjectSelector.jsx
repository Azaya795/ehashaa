// Step 2: choose which objects to place, their size, the street side and the rule set.
import { STREET_SIDES, TYPE_INFO } from '../constants'

export default function ObjectSelector({ objects, setObjects, rules, setRules, realPlot, streetChosen, onStreetChosen }) {
  const update = (i, field, value) => {
    const object = objects[i]
    const next = { ...object, [field]: value }
    if (object.type === 'ger' && field === 'width') next.length = value
    setObjects(objects.map((item, index) => index === i ? next : item))
  }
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
              <td><input type="checkbox" checked={o.enabled} aria-label={TYPE_INFO[o.type].label}
                onChange={(e) => update(i, 'enabled', e.target.checked)} /></td>
              <td><span className="swatch" style={{ background: TYPE_INFO[o.type].color }} />{TYPE_INFO[o.type].label}</td>
              <td><input type="number" min="0.5" step="any" aria-label={`${TYPE_INFO[o.type].label} өргөн`} value={o.width}
                disabled={!o.enabled} onChange={(e) => update(i, 'width', e.target.value)} /></td>
              <td><input type="number" min="0.5" step="any" aria-label={`${TYPE_INFO[o.type].label} урт`} value={o.length}
                disabled={!o.enabled || o.type === 'ger'} onChange={(e) => update(i, 'length', e.target.value)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {objects.some((o) => o.type === 'ger' && o.enabled) &&
        <p className="hint">Гэрийг боломжтой бол хойд хэсэгт, үүдийг урагш харуулж байрлуулна. Өргөн нь гэрийн голч.</p>}

      <div className="row">
        <label>
          Орцын тал
          <select value={realPlot && !streetChosen ? '' : rules.street_side}
            onChange={(e) => { set('street_side', e.target.value); onStreetChosen() }}>
            {realPlot && <option value="" disabled>Тал сонгох</option>}
            {STREET_SIDES.map((s, i) => <option key={s.value} value={s.value}>
              {realPlot ? ['Хойд', 'Өмнөд', 'Баруун', 'Зүүн'][i] : s.label} тал
            </option>)}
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

      <details className="advanced-rules">
      <summary>Зайн тохиргоо</summary>
      <label className="check">
        <input type="checkbox" checked={standard} onChange={(e) => set('rules_mode', e.target.checked ? 'standard' : 'custom')} />
        Дүрмийн үндсэн зайг ашиглах
      </label>
      {standard ? (
        <p className="hint">
          Байшин гудамжны хилээс ≥5 м, нэвтрэх замын хилээс ≥3 м. Гараж замын хилээс ≥5 м.
          Хөршийн хилээс байшин ≥3 м, гараж ≥1 м, байшин–гараж ≥6 м.
          Боломжтой үед ногоон талбайг газрын 30% хүртэл томруулна.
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
      </details>
    </div>
  )
}
