import { TYPE_INFO } from '../constants'

const number = new Intl.NumberFormat('mn-MN', { maximumFractionDigits: 2 })
const format = (value) => number.format(value)

export default function FitPanel({ fit, invalidSize, rules, objects, onSize }) {
  const data = fit?.data
  return (
    <section className="fit-panel" aria-labelledby="fit-heading">
      <h3 id="fit-heading" className="visually-hidden">Энэ хашаанд багтах хэмжээ</h3>
      {invalidSize ? <p className="hint">Сонгосон зүйлсийн өргөн, уртыг 0.5–200 м хооронд оруулна уу.</p>
        : fit?.error ? <p className="hint" role="status">Хэмжээний тооцоо амжилтгүй. Газрын хил болон оруулсан зайн утгыг шалгана уу.</p>
          : !data ? <p className="hint" role="status">Хил, зай, сонгосон зүйлсийг шалгаж байна…</p>
            : <>
              {rules.rules_mode === 'standard' ? <dl className="fit-limits">
                <div><dt>Барилгажилт ≤{data.building_cap_pct}%</dt><dd>{format(data.building_cap_m2)} м²</dd></div>
                <div><dt>Ногоон талбай ≥30%</dt><dd>{format(data.green_min_m2)} м²</dd></div>
              </dl> : <p className="hint">Таны оруулсан зайгаар тооцов.</p>}
              <p className="hint">Хэмжээ тус бүрийг сонгосон бусад зүйлтэй хамт шалгав.
                Хэмжээн дээр дарж төлөвлөгөөнд оруулна.</p>
              {data.entrances.status === 'short_frontage' &&
                <p className="error small" role="status">Орцод тохирох хэсэг олдсонгүй. Нэг шулуун хилд
                  {' '}{format(data.entrances.required_edge_m)} м болон дотогш нээгдэх зай шаардлагатай.</p>}
              <ul className="fit-options">
                {objects.map((object) => {
                  const sizes = data.options[object.type] ?? []
                  const min = sizes[0]?.area_m2
                  const max = sizes.at(-1)?.area_m2
                  const greenShortfall = object.type === 'green' && rules.rules_mode === 'standard' && max < data.green_min_m2
                  return <li key={object.type}>
                    <div className="fit-row"><strong>{TYPE_INFO[object.type].label}</strong>
                      <span>{!sizes.length ? 'Багтах жишиг хэмжээ олдсонгүй'
                        : `${format(min)}${min !== max ? `–${format(max)}` : ''} м²`}</span>
                    </div>
                    {!!sizes.length && <div className="fit-sizes">
                      {sizes.map((size) => {
                        const active = object.enabled && Number(object.width) === size.width && Number(object.length) === size.length
                        const label = object.type === 'ger'
                          ? `Ø ${format(size.width)} м` : `${format(size.width)} × ${format(size.length)} м`
                        return <button key={label} type="button" className="chip" aria-pressed={active}
                          aria-label={`${TYPE_INFO[object.type].label} ${label}`}
                          onClick={() => { if (!active) onSize(object.type, size) }}>{label}</button>
                      })}
                    </div>}
                    {greenShortfall && <p className="hint">Олдсон хэмжээ 30%-ийн шаардлагад хүрэхгүй байна.</p>}
                  </li>
                })}
              </ul>
              {rules.rules_mode === 'standard' && <p className="hint">
                Улаанбаатарын <a href="https://uds.ub.gov.mn/standard-one?id=7" target="_blank" rel="noreferrer">UCS 1105B:2023</a>-ыг
                жишиг болголоо. Байршилд мөрдөх шаардлагыг нягтална.
              </p>}
              {data.entrances.status === 'placed' && <details className="advanced-rules">
                <summary>Хашаа, хаалганы шаардлага</summary>
                <p className="hint">UCS 1105B:2023-ын 18-р бүлэгт хашааны өндөр 0.8–2 м, хаалга дотогш нээгддэг
                  эсвэл гүйдэг байхаар заасан. Гудамж 6 м-ээс нарийн бол булангийн үзэгдэх орчныг
                  3×3 м хэмжээгээр чөлөөлөх нөхцөлийг нягтална.</p>
              </details>}
            </>}
    </section>
  )
}
