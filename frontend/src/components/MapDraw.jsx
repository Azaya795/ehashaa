// Satellite map: the user finds the yard and clicks its corners (Leaflet + leaflet-draw + Esri World Imagery).
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet-draw/dist/leaflet.draw.css'
import { api } from '../api'
import { GATE_INFO, TYPE_INFO } from '../constants'
import { metersToLatLng } from '../geo'

const CENTER = [47.9445, 106.9195] // Ulaanbaatar, ger districts north of the centre
const IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const FENCE = { color: '#ffd84d', weight: 3, fillColor: '#ffd84d', fillOpacity: .12 }

async function loadDraw() {
  window.L = L // leaflet-draw is an old plugin that extends the global L
  await import('leaflet-draw')
  const { draw, edit } = L.drawLocal
  draw.toolbar.buttons.polygon = 'Хашаа зурах'
  Object.assign(draw.toolbar.actions, { title: 'Зурахаа болих', text: 'Болих' })
  Object.assign(draw.toolbar.finish, { title: 'Зурж дуусгах', text: 'Дуусгах' })
  Object.assign(draw.toolbar.undo, { title: 'Сүүлийн буланг арилгах', text: 'Буцаах' })
  Object.assign(draw.handlers.polygon.tooltip, {
    start: 'Хашааны эхний буланг дарна уу', cont: 'Дараагийн буланг дарна уу', end: 'Дуусгахдаа эхний буланг дахин дарна уу',
  })
  draw.handlers.polyline.error = '<strong>Хилийн шугам огтлолцож болохгүй.</strong>'
  Object.assign(edit.toolbar.actions.save, { title: 'Өөрчлөлтийг хадгалах', text: 'Хадгалах' })
  Object.assign(edit.toolbar.actions.cancel, { title: 'Өөрчлөлтийг болих', text: 'Болих' })
  Object.assign(edit.toolbar.buttons, { edit: 'Булан засах', editDisabled: 'Засах хашаа алга' })
  Object.assign(edit.handlers.edit.tooltip, { text: 'Буланг чирж зөв байранд нь тавина', subtext: 'Дараа нь Хадгалах дарна' })
}

export default function MapDraw({ plot, objects, gates, neighbors, onPlot }) {
  const host = useRef(null)
  const map = useRef(null)
  const fence = useRef(null)
  const plan = useRef(null)
  const save = useRef(null)
  const [error, setError] = useState(null)
  const [drawReady, setDrawReady] = useState(false)

  // The latest callback, without rebuilding the map on every render.
  useEffect(() => {
    save.current = async (layer) => {
      setError(null)
      const corners = layer.toGeoJSON().geometry.coordinates[0].slice(0, -1)
      const request = { epsg: 4326, corners, printed_area: null }
      try {
        const data = await api.coordinates(request)
        onPlot({ ...data, request, source: 'coordinates', drawn: true, name: 'Газрын зурагт зурсан хашаа' })
      } catch (failure) {
        setError(failure.message)
      }
    }
  })

  useEffect(() => {
    let cancelled = false
    const view = L.map(host.current, { center: CENTER, zoom: 17, maxZoom: 21 })
    L.tileLayer(IMAGERY, { maxNativeZoom: 19, maxZoom: 21,
      attribution: 'Зураг © Esri, Maxar, Earthstar Geographics · Зам, барилга © OpenStreetMap' }).addTo(view)
    L.control.scale({ imperial: false }).addTo(view)
    map.current = view
    plan.current = L.featureGroup().addTo(view)
    fence.current = L.featureGroup().addTo(view)
    loadDraw().then(() => {
      if (cancelled) return
      view.addControl(new L.Control.Draw({
        draw: { polygon: { allowIntersection: false, shapeOptions: FENCE }, polyline: false, rectangle: false,
          circle: false, circlemarker: false, marker: false },
        edit: { featureGroup: fence.current, remove: false },
      }))
      view.on(L.Draw.Event.CREATED, ({ layer }) => {
        fence.current.clearLayers().addLayer(layer)
        save.current(layer)
      })
      view.on(L.Draw.Event.EDITED, ({ layers }) => layers.eachLayer((layer) => save.current(layer)))
      setDrawReady(true)
    }).catch(() => { if (!cancelled) setError('Зурах хэрэгсэл ачаалсангүй. Хуудсаа дахин ачаална уу.') })
    const observer = new ResizeObserver(() => view.invalidateSize())
    observer.observe(host.current)
    return () => { cancelled = true; observer.disconnect(); view.remove() }
  }, [])

  // A plot that came from here or from cadastral coordinates.
  useEffect(() => {
    fence.current.clearLayers()
    if (!plot?.lonlat) return
    const layer = L.polygon(plot.lonlat.map(([lon, lat]) => [lat, lon]), FENCE)
    fence.current.addLayer(layer)
    map.current.fitBounds(layer.getBounds(), { maxZoom: 20, padding: [50, 50] })
  }, [plot])

  useEffect(() => {
    plan.current.clearLayers()
    if (!plot?.lonlat) return
    const place = metersToLatLng(plot.boundary, plot.lonlat)
    const add = (shape, text) => plan.current.addLayer(shape.bindTooltip(text))
    for (const points of neighbors) {
      add(L.polygon(points.map(place), { color: '#fff', weight: 1, dashArray: '4', fillColor: '#8b8f98', fillOpacity: .45 }),
        'Хөршийн барилга (OpenStreetMap)')
    }
    for (const object of objects.filter((item) => item.placed)) {
      const { color, label } = TYPE_INFO[object.type]
      const style = { color: '#2b2b2b', weight: 1, fillColor: color, fillOpacity: .88 }
      const shape = L.polygon(object.polygon.map(place), style)
      add(object.type === 'ger' ? L.circle(shape.getBounds().getCenter(), { ...style, radius: object.width / 2 }) : shape,
        `${label} · ${object.width} × ${object.length} м`)
    }
    for (const { kind, start, end } of gates) {
      add(L.polyline([place(start), place(end)], { color: GATE_INFO[kind].color, weight: 8 }), GATE_INFO[kind].label)
    }
  }, [plot, objects, gates, neighbors])

  function locate() {
    setError(null)
    map.current.once('locationerror', () => setError('Байршил тогтоох боломжгүй байна. Газрын зургийг чирж хашаагаа олно уу.'))
    map.current.locate({ setView: true, maxZoom: 19 })
  }

  return <div className="map-view">
    <div ref={host} className="map-canvas" aria-label="Хиймэл дагуулын зураг" />
    <div className="map-actions">
      <button type="button" className="primary" disabled={!drawReady}
        onClick={() => host.current.querySelector('.leaflet-draw-draw-polygon')?.click()}>
        {plot?.lonlat ? 'Дахин зурах' : 'Хашаагаа зурах'}
      </button>
      <button type="button" onClick={locate}>Миний байршил</button>
    </div>
    {error && <p className="map-error" role="alert">{error}</p>}
  </div>
}
