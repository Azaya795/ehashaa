const OPTIONS = {
  water: ['Усны эх үүсвэр', { unknown: 'Тодорхойгүй', network: 'Төвлөрсөн шугам', delivery: 'Зөөврийн ус, нөөц сав', well: 'Худаг судлах' }],
  sewer: ['Бохир ус', { unknown: 'Тодорхойгүй', network: 'Төвлөрсөн шугам', onsite: 'Бие даасан шийдэл' }],
  power: ['Цахилгаан', { unknown: 'Тодорхойгүй', network: 'Төвлөрсөн шугам', onsite: 'Бие даасан эх үүсвэр' }],
  heat: ['Дулаан', { unknown: 'Тодорхойгүй', network: 'Төвлөрсөн шугам', onsite: 'Бие даасан халаалт' }],
}

const format = (value) => new Intl.NumberFormat('mn-MN').format(value)

export function InfrastructureInputs({ settingsRef, value, onChange, irrigated }) {
  const set = (name, next) => onChange({ ...value, [name]: next })
  return <details className="advanced-rules infrastructure-inputs" ref={settingsRef}>
    <summary>Дэд бүтэц, усалгаа</summary>
    {Object.entries(OPTIONS).map(([name, [label, options]]) => <label key={name}>{label}
      <select value={value[name]} onChange={(event) => set(name, event.target.value)}>
        {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>)}
    {irrigated && <div className="row">
      <label>Усалгаа (л/м²/өдөр)
        <input type="number" min="0.1" max="40" step="0.1" value={value.irrigation_rate}
          onChange={(event) => set('irrigation_rate', event.target.value)} />
      </label>
      <label>Нөөц (өдөр)
        <input type="number" min="1" max="30" value={value.storage_days}
          onChange={(event) => set('storage_days', event.target.value)} />
      </label>
      <p className="hint">Ургамал, улиралд тааруулж жишиг орцоо засна уу.</p>
    </div>}
  </details>
}

export function InfrastructureResult({ data: info, objects }) {
  if (!info) return null
  const waste = objects.some((object) => object.type === 'waste' && object.placed)
  return <details className="utility-result">
    <summary>Дэд бүтэц, усалгаа{info.irrigated_area_m2 > 0 && ` · ${format(info.liters_per_day)} л/өдөр`}</summary>
    {info.irrigated_area_m2 > 0 && <p className="hint">
      {format(info.irrigated_area_m2)} м² ногооны талбай, хүлэмж × {format(info.irrigation_rate)} л/м²/өдөр.
      {' '}{info.storage_days} өдрийн жишиг нөөц {format(info.storage_liters)} л.
    </p>}
    <dl className="utilities">
      <div><dt>Ус</dt><dd>{info.water} <a href={info.water_source_url} target="_blank" rel="noreferrer">Холбогдох хууль</a></dd></div>
      <div><dt>Бохир ус</dt><dd>{info.sewer}</dd></div>
      <div><dt>Цахилгаан</dt><dd>{info.power}</dd></div>
      <div><dt>Дулаан</dt><dd>{info.heat}</dd></div>
      {waste && <div><dt>Хогийн савны цэг</dt><dd>Хаягдлыг ангилан, орон нутгийн хуваариар хүлээлгэн өгнө.
        {' '}<a href="https://legalinfo.mn/mn/detail/12652" target="_blank" rel="noreferrer">Хог хаягдлын тухай хууль</a></dd></div>}
    </dl>
    <p className="hint"><a href={info.utilities_source_url} target="_blank" rel="noreferrer">UCS 1105B:2023, §10–13</a></p>
  </details>
}
