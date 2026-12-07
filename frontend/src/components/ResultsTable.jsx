// Side-by-side comparison of all layout alternatives.
const ROWS = [
  ['Эрэмбэ', (l) => `#${l.rank}`],
  ['Сургасан загварын оноо (1–5)', (l) => (l.ml_score ?? '—')],
  ['Дүрмийн оноо (0–100)', (l) => l.rule_score],
  ['Норм дүрэм (хангасан / зөрчилтэй)', (l) => `${l.compliance_summary.passed} / ${l.compliance_summary.failed}`],
  ['Багтсан объект', (l) => `${l.metrics.placed_count} / ${l.metrics.requested_count}`],
  ['Барилгын талбай (м²)', (l) => l.metrics.building_area],
  ['Зогсоолын талбай (м²)', (l) => l.metrics.parking_area],
  ['Ногоон талбай (м²)', (l) => l.metrics.green_area],
  ['Сул талбай (м²)', (l) => l.metrics.open_area],
  ['Газар ашиглалт (%)', (l) => l.metrics.utilization_pct],
  ['Барилгын эзлэх хувь (%)', (l) => l.metrics.building_coverage_pct],
  ['Ногоон (%)', (l) => l.metrics.green_pct],
  ['Давхцал', (l) => l.metrics.overlap_count],
  ['Хилээс гарсан', (l) => l.metrics.boundary_violations],
  ['Зайн дүрмийн зөрчил', (l) => l.metrics.spacing_violations],
  ['Хамгийн бага зай (м)', (l) => l.metrics.min_gap_m ?? '—'],
  ['Байшин ↔ гудамж (м)', (l) => l.metrics.house_to_street_m ?? '—'],
  ['Байшин ↔ хөршийн хил (м)', (l) => l.metrics.house_to_neighbor_m ?? '—'],
  ['Байшингийн өмнө тал чөлөөтэй (м)', (l) => l.metrics.house_south_open_m ?? '—'],
  ['Байшин ↔ хөршийн барилга (м)', (l) => l.metrics.house_to_neighbor_building_m ?? '—'],
  ['Жорлон ↔ сууц (м)', (l) => l.metrics.toilet_to_dwelling_m ?? '—'],
  ['Гараж ↔ байшин (м)', (l) => l.metrics.garage_to_house_m ?? '—'],
  ['Хаалга ↔ зогсоол (м)', (l) => l.metrics.parking_to_gate_m ?? '—'],
  ['Хилийн болон зайн шалгалт', (l) => (l.metrics.is_valid ? 'Хангасан' : 'Зөрчилтэй')],
]

export default function ResultsTable({ layouts }) {
  return (
    <div className="table-wrap">
      <table className="results-table">
        <thead>
          <tr>
            <th>Үзүүлэлт</th>
            {layouts.map((l) => (
              <th key={l.id} className={l.rank === 1 ? 'best' : ''}>Хувилбар {l.id}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, get]) => (
            <tr key={label}>
              <td>{label}</td>
              {layouts.map((l) => (
                <td key={l.id} className={l.rank === 1 ? 'best' : ''}>{get(l)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
