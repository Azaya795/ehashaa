const EPSG_UTM = /\b326\s*(4[5-9]|50)\b/
const UTM_ZONE = /\bUTM\s*(?:ZONE\s*)?(4[5-9]|50)\s*N?\b/i
const UTM_TOKEN = /(?<![\d.])(?:\d{6,7}\.\d{1,12}|\d{6,9})(?![\d.])/g
const DEGREES_TOKEN = /(?<![\d.])(?:\d{2,3}\.\d{4,12}|\d{8,13})(?![\d.])/g
const LOCAL_ROW = /^\s*[PР]?\s*\d{1,3}[.)]?\s+([+-]?\d{1,5}(?:[.,]\d{1,4})?)\s+([+-]?\d{1,5}(?:[.,]\d{1,4})?)\s*$/i
export const MAX_CORNERS = 100
export const emptyCorners = () => Array.from({ length: 4 }, () => ['', ''])

function normalize(text) {
  const digits = { O: '0', B: '8', Z: '2' }
  return text.replace(/(?<![a-z\d])[S$§](?=[45]\d{6}[.,])/gi, '')
    .replace(/(?<![a-z\d])[S$§](?=\d{5})/gi, '5')
    .replace(/\d[\dOBZ]+(?=[.,\s]|$)/gi, (cell) => cell.replace(/[OBZ]/gi, (letter) => digits[letter.toUpperCase()]))
    .replace(/(?<=[\d.])\/(?=\d)/g, '7')
    .replace(/(?<![\d.])(\d{6,7}),([0-9]{1,12})(?![\d.])/g, '$1.$2')
    .replace(/(?<![\d.])(\d{6,7})\s*[.,·]\s*(\d{1,4})(?![\d.])/g, '$1.$2')
    .replace(/(?<![\d.])(\d{2,3})\s*[.,·]\s*(\d{4,12})(?![\d.])/g, '$1.$2')
}

function decimalValue(token, integerDigits) {
  return token.includes('.') ? token : `${token.slice(0, integerDigits)}.${token.slice(integerDigits)}`
}

const inRange = (value, min, max) => Number(value) >= min && Number(value) <= max

function edgeLength(text) {
  const tail = text.trim().match(/^([\d.,]+)$/)?.[1]?.replace(',', '.')
  if (!tail) return undefined
  const value = Number(!tail.includes('.') && tail.length >= 3 ? decimalValue(tail, -2) : tail)
  return value > 0 && value <= 1600 ? value : undefined
}

export function parseCoordinateLine(text, allowLocal = false) {
  const normalized = normalize(text)
  for (const [pattern, geographic] of [[UTM_TOKEN, false], [DEGREES_TOKEN, true]]) {
    const tokens = [...normalized.matchAll(pattern)]
    for (let i = 1; i < tokens.length; i += 1) {
      const [left, right] = [tokens[i - 1], tokens[i]]
      if (/\d/.test(normalized.slice(left.index + left[0].length, right.index))) continue
      const explicitDecimals = [left, right].filter(([value]) => value.includes('.')).length
      const easting = (token) => geographic ? decimalValue(token, token.startsWith('1') ? 3 : 2)
        : token.length >= 8 ? decimalValue(token, -2) : token
      const northing = (token) => geographic ? decimalValue(token, 2) : easting(token)
      for (const [east, north] of [[left[0], right[0]], [right[0], left[0]]]) {
        const x = easting(east), y = northing(north)
        const valid = geographic ? inRange(x, 87, 120) && inRange(y, 41, 53)
          : inRange(x, 100000, 900000) && inRange(y, 4500000, 6000000)
        if (!valid) continue
        const edge = edgeLength(normalized.slice(right.index + right[0].length))
        return { point: [x, y], geographic, explicitDecimals, ...(edge ? { edge } : {}) }
      }
    }
  }
  const local = allowLocal && text.match(LOCAL_ROW)
  if (local) {
    const point = local.slice(1).map((value) => value.replace(',', '.'))
    return { point, geographic: false, local: true, explicitDecimals: point.filter((value) => value.includes('.')).length }
  }
  return null
}

export function readMetadata(text) {
  text = text.replace(/_/g, ' ')
  const epsg = text.match(EPSG_UTM) || text.match(UTM_ZONE)
  const local = /\bX\s*\(\s*[mм]\s*\)/i.test(text) && /\bY\s*\(\s*[mм]\s*\)/i.test(text)
  const lines = text.split('\n')
  const labeled = lines.filter((line) => /\barea\b|талбай|квадрат|\bkba[a-z]*at\b/i.test(line)
    || /\bta[nl][a-z\d]{2,7}\s+[a-z\d]{3,9}\s*[:;]?\s*\d[\d .,'’]*\s+[a-z]{4,10}\s+me[a-z]{2,4}\b/i.test(line))
  const squareMeters = /\b(\d{1,3}(?:[ '\u00a0’]\d{3})+(?:[.,]\d+)?|\d{2,9}(?:[.,]\d+)?)\s*(?:[mм][²2?*]|кв\.?\s*м|квадрат\s+метр|square\s+met[re]+s?)(?!\w)/i
  const withUnits = labeled.map((line) => line.match(squareMeters)?.[1]).find(Boolean)
  const afterLabel = labeled.map((line) => line.match(/(?:[:=]\s*)?(\b\d{1,3}(?:[ '\u00a0’]\d{3})+(?:[.,]\d+)?|\b\d{2,9}(?:[.,]\d+)?\b)/)?.[1]).find(Boolean)
  const standalone = lines.map((line) => line.match(squareMeters)?.[1]).find(Boolean)
  return {
    epsg: epsg ? `326${epsg[1]}` : /\bEPSG\s*:?\s*4326\b/i.test(text) ? '4326' : '',
    printedArea: (withUnits ?? afterLabel ?? standalone ?? '').replace(/[ '\u00a0’]/g, '').replace(',', '.'),
    ...(local ? { local: true } : {}),
  }
}

function pointKey(point) {
  return point.map(Number).join(',')
}

export function isNearby(points, geographic) {
  if (points.length < 2) return false
  return [0, 1].every((i) => {
    const values = points.map((point) => Number(point[i]))
    return Math.max(...values) - Math.min(...values) <= (geographic ? .015 : 1000)
  })
}

function metricPoints(points, geographic) {
  const [originX, originY] = points[0].map(Number)
  const scaleY = geographic ? 111130 : 1
  const scaleX = geographic ? 111320 * Math.cos(originY * Math.PI / 180) : 1
  return points.map(([x, y]) => [(Number(x) - originX) * scaleX, (Number(y) - originY) * scaleY])
}

function estimatedArea(points) {
  return Math.abs(points.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % points.length]
    return sum + x * nextY - y * nextX
  }, 0)) / 2
}

export function matchesPrintedArea(area, printedArea) {
  return Math.abs(area - Number(printedArea)) <= Math.max(3, Number(printedArea) * .02)
}

function cornerNumber(line = '') {
  const number = Number(line.match(/^\s*[PР]?\s*(\d{1,3})(?:[.)])?\s+(?=\S)/i)?.[1])
  return number >= 1 && number <= MAX_CORNERS ? number : null
}

function groupsIn(scans) {
  return scans.flatMap((rows) => {
    const groups = []
    let group = []
    for (const row of rows) {
      const number = cornerNumber(row.line)
      if (group.length && (number === 1 || row.geographic !== group[0].geographic || row.local !== group[0].local)) {
        groups.push(group)
        group = []
      }
      group.push({ ...row, number })
    }
    if (group.length) groups.push(group)
    return groups
  })
}

function closePoint(a, b, geographic) {
  return a.every((value, i) => Math.abs(Number(value) - Number(b[i])) <= (geographic ? .000004 : .25))
}

function appearsTruncated(table, groups) {
  return groups.some((group) => {
    if (group[0].geographic !== table.geographic) return false
    const extra = group.length > table.points.length || group.some(({ number }) => number > table.points.length)
    if (!extra || !isNearby(group.map(({ point }) => point), table.geographic)) return false
    const same = group.filter(({ point, number }) => {
      if (number && table.points[number - 1]) return closePoint(point, table.points[number - 1], table.geographic)
      return !number && table.points.some((corner) => closePoint(point, corner, table.geographic))
    })
    return same.length >= 2
  })
}

export function chooseTable(scans, printedArea) {
  const groups = groupsIn(scans)
  const tables = new Map()
  for (const group of groups) {
    if (group.length < 3 || group.length > MAX_CORNERS || group.some(({ number }, i) => number && number !== i + 1)) continue
    const points = group.map(({ point }) => point)
    const geographic = group[0].geographic
    const local = group[0].local
    if (new Set(points.map(pointKey)).size !== points.length || !isNearby(points, geographic)) continue
    const meters = metricPoints(points, geographic)
    const area = estimatedArea(meters)
    if (area < 10 || appearsTruncated({ points, geographic }, groups)) continue
    const key = points.map(pointKey).join(';')
    const score = group.reduce((sum, row) => sum + row.explicitDecimals, 0)
    const edgeMatches = group.filter(({ edge }, i) => {
      if (!edge) return false
      const [x, y] = meters[i], [nx, ny] = meters[(i + 1) % meters.length]
      return Math.abs(Math.hypot(nx - x, ny - y) - edge) <= Math.max(.5, edge * .015)
    }).length
    const previous = tables.get(key)
    tables.set(key, { points, geographic, local, area, score: Math.max(score, previous?.score ?? 0),
      edgeMatches: Math.max(edgeMatches, previous?.edgeMatches ?? 0), repeats: (previous?.repeats ?? 0) + 1 })
  }
  if (!tables.size) return { table: null, ambiguous: false }
  if (tables.size === 1) return { table: tables.values().next().value, ambiguous: false }
  let entries = [...tables.values()]
  if (Number(printedArea) > 0) {
    const matches = entries.filter(({ area }) => matchesPrintedArea(area, printedArea))
    if (matches.length === 1) return { table: matches[0], ambiguous: false }
    if (matches.length > 1) entries = matches
  }
  // Different OCR passes can disagree by a digit. Keep more precise readings only
  // when they describe the same parcel rather than picking a different table.
  entries.sort((a, b) => b.edgeMatches - a.edgeMatches || b.score - a.score || b.repeats - a.repeats)
  const [best] = entries
  if (entries.every((entry) =>
    entry.geographic === best.geographic && entry.points.length === best.points.length
      && entry.points.every((point, i) => closePoint(point, best.points[i], best.geographic)))) {
    return { table: best, ambiguous: false }
  }
  if (printedArea && matchesPrintedArea(best.area, printedArea) && best.edgeMatches >= best.points.length - 1
      && best.edgeMatches >= entries[1].edgeMatches + 2) return { table: best, ambiguous: false }
  return { table: null, ambiguous: true }
}

// Separate Long/Lat and UTM tables when a cadastral print includes both. The
// distances across every vertex pair distinguish two readings of the same ring
// from a different table; the operator still confirms the selected coordinates.
function sameGeometry(a, b) {
  if (a.points.length !== b.points.length) return false
  const first = metricPoints(a.points, a.geographic), second = metricPoints(b.points, b.geographic)
  return first.every(([x, y], i) => first.slice(i + 1).every(([nx, ny], j) => {
    const index = i + j + 1
    const distance = Math.hypot(nx - x, ny - y)
    const reference = Math.hypot(second[index][0] - second[i][0], second[index][1] - second[i][1])
    return Math.abs(distance - reference) <= Math.max(1, distance * .008)
  }))
}

export function chooseWorldTable(scans, meta) {
  const utm = chooseTable(scans.map((rows) => rows.filter((row) => !row.geographic)), meta.printedArea)
  const degrees = chooseTable(scans.map((rows) => rows.filter((row) => row.geographic)), meta.printedArea)
  if (utm.table && degrees.table) {
    if (sameGeometry(utm.table, degrees.table)) return meta.epsg && meta.epsg !== '4326' ? utm : degrees
    if (meta.printedArea) {
      const utmMatches = matchesPrintedArea(utm.table.area, meta.printedArea)
      const degreesMatch = matchesPrintedArea(degrees.table.area, meta.printedArea)
      if (utmMatches !== degreesMatch) return utmMatches ? utm : degrees
    }
    return { table: null, ambiguous: true }
  }
  if (utm.table && !degrees.ambiguous) return utm
  if (degrees.table && !utm.ambiguous) return degrees
  const supported = utm.table ? utm : degrees
  if (supported.table && meta.printedArea && matchesPrintedArea(supported.table.area, meta.printedArea)
      && supported.table.edgeMatches >= supported.table.points.length - 1) return supported
  return { table: null, ambiguous: utm.ambiguous || degrees.ambiguous }
}

export function plausiblePartial(rows) {
  const [group, other] = groupsIn([rows])
  if (!group || other || group.length < 2 || !isNearby(group.map(({ point }) => point), group[0].geographic)) return null
  const numbered = group.map(({ number }) => number)
  if (numbered.some((number) => !number) || new Set(numbered).size !== group.length) return null
  const count = Math.max(4, ...numbered)
  if (count === group.length) return null
  return Array.from({ length: count }, (_, index) => group[numbered.indexOf(index + 1)]?.point ?? ['', ''])
}
