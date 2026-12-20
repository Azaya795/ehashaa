// Team page: rate the generated layouts 1-5. These human ratings are the labels of the ML model.
import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'

const MEANING = { 1: 'Маш муу', 2: 'Муу', 3: 'Дунд', 4: 'Сайн', 5: 'Маш сайн' }

export default function RatingPage() {
  const [raters, setRaters] = useState([])
  const [rater, setRater] = useState(null)
  const [rows, setRows] = useState([])
  const [index, setIndex] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const row = rows[index]
  const done = rows.filter(({ rating }) => rating).length

  useEffect(() => { api.raters().then(setRaters).catch((failure) => setError(failure.message)) }, [])

  async function open(number) {
    setError(null)
    try {
      const data = await api.ratings(number)
      const next = data.findIndex(({ rating }) => !rating)
      setRows(data)
      setIndex(next === -1 ? 0 : next)
      setRater(number)
    } catch (failure) {
      setError(failure.message)
    }
  }

  const rate = useCallback(async (rating) => {
    if (!row || saving) return
    setSaving(true)
    setError(null)
    try {
      await api.rate({ rater, layout_id: row.layout_id, rating })
      setRows((current) => current.map((item) => item.layout_id === row.layout_id ? { ...item, rating: String(rating) } : item))
      setIndex((current) => Math.min(current + 1, rows.length - 1))
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }, [row, rater, rows.length, saving])

  useEffect(() => {
    if (!rater) return
    const onKey = (event) => {
      if (event.target.closest?.('input, select') || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return
      if (/^[1-5]$/.test(event.key)) rate(Number(event.key))
      else if (event.key === 'ArrowLeft') setIndex((current) => Math.max(0, current - 1))
      else if (event.key === 'ArrowRight') setIndex((current) => Math.min(rows.length - 1, current + 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [rater, rate, rows.length])

  if (!rater) return <div className="rating">
    <p>Өөрийн дугаарыг сонгоно уу. Бусдын үнэлгээг харахгүй, бие даан үнэлнэ.</p>
    <div className="rating-raters">{raters.map((item) => <button key={item.rater} type="button" onClick={() => open(item.rater)}>
      <strong>{item.rater}-р гишүүн</strong><span>{item.done} / {item.total} үнэлсэн</span>
    </button>)}</div>
    {error && <p className="error" role="alert">{error}</p>}
  </div>

  return <div className="rating">
    <div className="rating-head">
      <strong>{rater}-р гишүүн · {done} / {rows.length}</strong>
      <button type="button" className="link" onClick={() => { setRater(null); api.raters().then(setRaters).catch(() => {}) }}>Гишүүн солих</button>
    </div>
    <progress value={done} max={rows.length} aria-label="Үнэлсэн хувь" />
    {done === rows.length && <p className="ok">Бүгдийг үнэллээ. data/ml/v2/ratings_rater{rater}.csv файлаа commit хийгээрэй.</p>}
    <img key={row.layout_id} src={api.ratingImage(row.layout_id)} alt={`Хувилбар ${row.layout_id}`} />
    <p className="hint">{row.layout_id} · Энэ хашаанд амьдрахад хэр тохиромжтой вэ ?</p>
    <div className="rating-buttons">{[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" disabled={saving}
      className={row.rating === String(value) ? 'active' : ''} aria-pressed={row.rating === String(value)} onClick={() => rate(value)}>
      <strong>{value}</strong><span>{MEANING[value]}</span>
    </button>)}</div>
    <div className="rating-head">
      <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>← Өмнөх</button>
      <span className="hint">Гараас 1–5, ← → товч ашиглаж болно</span>
      <button type="button" disabled={index === rows.length - 1} onClick={() => setIndex(index + 1)}>Дараах →</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </div>
}
