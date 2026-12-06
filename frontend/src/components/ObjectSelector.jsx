// Step 2: choose which objects to place, their size, the street side and the rule set.
import { replaceObject, STREET_SIDES, SUGGESTED_TYPES, TYPE_INFO } from '../constants'

const MAIN_TYPES = new Set(['house', 'garage', 'green', 'garden'])

function ObjectTable({ objects, update }) {
  return <table className="objects-table">
    <thead><tr><th></th><th>Байгууламж</th><th>Өргөн (м)</th><th>Урт (м)</th></tr></thead>
    <tbody>{objects.map((object) => {
      const info = TYPE_INFO[object.type]
      return <tr key={object.type}>
        <td><input type="checkbox" checked={object.enabled} aria-label={info.label}
          onChange={(event) => update(object, 'enabled', event.target.checked)} /></td>
        <td><span className="swatch" style={{ background: info.color }} />{info.label}</td>
        <td><input type="number" min="0.5" step="any" aria-label={`${info.label} өргөн`} value={object.width}
          data-object-width={object.type}
          disabled={!object.enabled} onChange={(event) => update(object, 'width', event.target.value)} /></td>
        <td><input type="number" min="0.5" step="any" aria-label={`${info.label} урт`} value={object.length}
          disabled={!object.enabled || object.type === 'ger'} onChange={(event) => update(object, 'length', event.target.value)} /></td>
      </tr>
    })}</tbody>
  </table>
}

export default function ObjectSelector({ objects, setObjects, rules, setRules, realPlot, streetChosen, onStreetChosen }) {
  const update = (object, field, value) => {
    const next = { ...object, [field]: value }
    if (object.type === 'ger' && field === 'width') next.length = value
    setObjects(replaceObject(objects, next))
  }
  const set = (field, value) => setRules({ ...rules, [field]: value })
  const standard = rules.rules_mode === 'standard'
  const extra = objects.filter(({ type }) => !MAIN_TYPES.has(type))
  const extraCount = extra.filter(({ enabled }) => enabled).length

  return (
    <div>
      <ObjectTable objects={objects.filter(({ type }) => MAIN_TYPES.has(type))} update={update} />
      <details className="advanced-rules">
        <summary>Нэмэлт байгууламж{extraCount > 0 && ` · ${extraCount} сонгосон`}</summary>
        <ObjectTable objects={extra} update={update} />
      </details>
      <div className="row">
        <label>Машины тоо
          <select value={rules.vehicle_count} onChange={(event) => set('vehicle_count', Number(event.target.value))}>
            {Array.from({ length: 9 }, (_, count) => <option key={count} value={count}>{count}</option>)}
          </select>
        </label>
        <label className="check open-space"><input type="checkbox" checked={rules.fill_open_space}
          onChange={(event) => set('fill_open_space', event.target.checked)} /> Сул зайд тохижилт санал болгох</label>
      </div>
      {rules.fill_open_space && <details className="advanced-rules">
        <summary>Автомат саналын сонголт</summary>
        {SUGGESTED_TYPES.map((type) => <label className="check" key={type}>
          <input type="checkbox" checked={!rules.exclude_suggestions.includes(type)}
            onChange={(event) => set('exclude_suggestions', event.target.checked
              ? rules.exclude_suggestions.filter((item) => item !== type) : [...rules.exclude_suggestions, type])} />
          {TYPE_INFO[type].label}
        </label>)}
      </details>}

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
            <option value="street">Гудамж</option>
            <option value="access">Нэвтрэх зам</option>
          </select>
        </label>
      </div>

      <details className="advanced-rules">
      <summary>Зайн тохиргоо</summary>
      <label className="check">
        <input type="checkbox" checked={standard} onChange={(e) => set('rules_mode', e.target.checked ? 'standard' : 'custom')} />
        Дүрмийн үндсэн зайг ашиглах
      </label>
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
