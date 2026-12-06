import { TYPE_INFO } from '../constants'

export default function FitIssues({ objects, fit, options, onResize, onEditSize, onRemove, onVehicles, onExclude, onConfigureWater }) {
  const missing = objects.filter((object) => !object.placed && !object.suggested)
  const skipped = objects.filter((object) => !object.placed && object.suggested)

  return <>
    {missing.length > 0 && <section className="fit-issues" aria-label="Багтаагүй байгууламж">
      <h3>Багтаагүй · {missing.length}</h3>
      {missing.map((object) => {
        const { type, width, length, note } = object
        const sizes = fit?.options?.[type] ?? []
        const smaller = [...sizes].reverse().find((size) => size.area_m2 < width * length - .01)
        const vehicles = object.vehicles
        const editable = options.some((item) => item.type === type)
        return <div className="fit-issue" key={type}>
          <strong>{TYPE_INFO[type].label} · {vehicles ? `${vehicles} машин` : `${width} × ${length} м`}</strong>
          <p className="hint">{note}</p>
          <div className="issue-actions">
            {smaller && editable && <button type="button" onClick={() => onResize(type, smaller)}>
              {smaller.width} × {smaller.length} м болгох
            </button>}
            {editable && !smaller && <button type="button" onClick={() => onEditSize(type)}>Хэмжээ засах</button>}
            {vehicles ? <button type="button" onClick={() => onVehicles(vehicles - 1)}>
              {vehicles > 1 ? `${vehicles - 1} машин болгох` : 'Зогсоол хасах'}
            </button> : editable && <button type="button" onClick={() => onRemove(type)}>Хасах</button>}
            {type === 'tank' && <button type="button" onClick={onConfigureWater}>Усалгааны тохиргоо</button>}
          </div>
        </div>
      })}
    </section>}
    {skipped.length > 0 && <details>
      <summary>Сул зайд багтаагүй санал · {skipped.length}</summary>
      <ul className="skipped-suggestions">
        {skipped.map(({ type, width, length }) => <li key={type}>
          <span>{TYPE_INFO[type].label} · {width} × {length} м</span>
          <button type="button" onClick={() => onExclude(type)}>Санал болгохгүй</button>
        </li>)}
      </ul>
    </details>}
  </>
}
