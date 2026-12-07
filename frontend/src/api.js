// All calls to the FastAPI backend live in this one file.
const BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000'

async function request(path, options = {}) {
  let res
  try {
    res = await fetch(BASE + path, options)
  } catch {
    throw new Error(`Backend-д холбогдож чадсангүй (${BASE}). Backend ажиллаж байгаа эсэхийг шалгана уу.`)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const d = data.detail
    const msg = Array.isArray(d) ? d.map((e) => `${e.loc?.slice(1).join('.')}: ${e.msg}`).join('; ') : d
    throw new Error(msg || `Алдаа: HTTP ${res.status}`)
  }
  return data
}

const json = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export const api = {
  health: () => request('/api/health'),
  samples: () => request('/api/samples'),
  rectangle: (width, length) => request('/api/plots/rectangle', json({ width, length })),
  coordinates: (body) => request('/api/plots/coordinates', json(body)),
  siteContext: (body) => request('/api/plots/site-context', json(body)),
  fromPixels: (body) => request('/api/boundary/from-pixels', json(body)),
  detect: (file) => {
    const form = new FormData()
    form.append('file', file)
    return request('/api/boundary/detect', { method: 'POST', body: form })
  },
  fit: (body, signal) => request('/api/layouts/fit', { ...json(body), signal }),
  generate: (body, useAI) => request(`/api/layouts/generate?use_ai=${useAI}`, json(body)),
  explain: (result) => request('/api/layouts/explain', json(result)),
  saveTrainingPlot: (body) => request('/api/labeling/plots', json(body)),
  raters: () => request('/api/labeling/raters'),
  ratings: (rater) => request(`/api/labeling/ratings/${rater}`),
  rate: (body) => request('/api/labeling/ratings', json(body)),
  ratingImage: (layoutId) => `${BASE}/api/labeling/images/${layoutId}`,
  rules: () => request('/api/rules'),
  askRules: (question) => request('/api/rules/ask', json({ question })),
}
