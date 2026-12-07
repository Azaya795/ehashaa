// Converts plot meters (x east, y south) back to [lat, lon] for the satellite map.
// Over one yard the projection is linear, so a least-squares fit through the fence corners is exact enough.
export function metersToLatLng(boundary, lonlat) {
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length
  const mx = mean(boundary.map(([x]) => x)), my = mean(boundary.map(([, y]) => y))
  const mLon = mean(lonlat.map(([lon]) => lon)), mLat = mean(lonlat.map(([, lat]) => lat))
  let xx = 0, xy = 0, yy = 0
  const right = { lon: [0, 0], lat: [0, 0] }
  boundary.forEach(([px, py], i) => {
    const x = px - mx, y = py - my
    xx += x * x; xy += x * y; yy += y * y
    right.lon[0] += x * (lonlat[i][0] - mLon); right.lon[1] += y * (lonlat[i][0] - mLon)
    right.lat[0] += x * (lonlat[i][1] - mLat); right.lat[1] += y * (lonlat[i][1] - mLat)
  })
  const det = xx * yy - xy * xy
  const solve = ([a, b]) => [(a * yy - b * xy) / det, (b * xx - a * xy) / det]
  const lon = solve(right.lon), lat = solve(right.lat)
  return ([x, y]) => [mLat + lat[0] * (x - mx) + lat[1] * (y - my), mLon + lon[0] * (x - mx) + lon[1] * (y - my)]
}
