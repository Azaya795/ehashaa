const EPSG_UTM = /\b326\s*(4[5-9]|50)\b/
const UTM_ZONE = /\bUTM\s*(?:ZONE\s*)?(4[5-9]|50)\s*N?\b/i
const UTM_TOKEN = /(?<![\d.])(?:\d{6,7}\.\d{1,4}|\d{6,9})(?![\d.])/g
const DEGREES_TOKEN = /(?<![\d.])\d{2,3}\.\d{4,10}(?![\d.])/g
export const MAX_CORNERS = 100
export const emptyCorners = () => Array.from({ length: 4 }, () => ['', ''])

function normalize(text) {
  return text.replace(/(?<![a-z\d])[S$§](?=\d{5})/gi, '5')
    .replace(/(?<=\d)\s*[.,·]\s*(?=\d)/g, '.')
    .replace(/(?<=\d)[Oo](?=\d)/g, '0')
}

function coordinateValue(token, geographic) {
  return !geographic && token.length >= 8 && !token.includes('.') ? `${token.slice(0, -2)}.${token.slice(-2)}` : token
}

const inRange = (value, min, max) => Number(value) >= min && Number(value) <= max

export function parseCoordinateLine(text) {
  const normalized = normalize(text)
  for (const [pattern, geographic] of [[UTM_TOKEN, false], [DEGREES_TOKEN, true]]) {
    const tokens = [...normalized.matchAll(pattern)]
    for (let i = 1; i < tokens.length; i += 1) {
      const [left, right] = [tokens[i - 1], tokens[i]]
      if (/\d/.test(normalized.slice(left.index + left[0].length, right.index))) continue
      const a = coordinateValue(left[0], geographic), b = coordinateValue(right[0], geographic)
      const x = geographic ? (value) => inRange(value, 87, 120) : (value) => inRange(value, 100000, 900000)
      const y = geographic ? (value) => inRange(value, 41, 53) : (value) => inRange(value, 4500000, 6000000)
      const explicitDecimals = [left, right].filter(([value]) => value.includes('.')).length
      if (x(a) && y(b)) return { point: [a, b], geographic, explicitDecimals }
      if (x(b) && y(a)) return { point: [b, a], geographic, explicitDecimals }
    }
  }
  return null
}

export function readMetadata(text) {
  const epsg = text.match(EPSG_UTM) || text.match(UTM_ZONE)
  const lines = text.split('\n')
  const areaLine = lines.find((line) =>
    /\barea\b|талбай|квадрат|\bkba[a-z]*at\b|\b\d+(?:[.,]\d+)?\s*(?:m²|m2|м²)(?!\w)/i.test(line)
      || /\bta[nl][a-z\d]{2,7}\s+[a-z\d]{3,9}\s*[:;]?\s*\d{2,6}(?:[.,]\d+)?\s+[a-z]{4,10}\s+me[a-z]{2,4}\b/i.test(line))
  return {
    epsg: epsg ? `326${epsg[1]}` : /\bEPSG\s*:?\s*4326\b/i.test(text) ? '4326' : '',
    printedArea: areaLine?.match(/\b\d{2,6}(?:[.,]\d+)?\b/)?.[0]?.replace(',', '.') ?? '',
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

function estimatedArea(points, geographic) {
  const [originX, originY] = points[0].map(Number)
  const scaleY = geographic ? 111130 : 1
  const scaleX = geographic ? 111320 * Math.cos(originY * Math.PI / 180) : 1
  const local = points.map(([x, y]) => [(Number(x) - originX) * scaleX, (Number(y) - originY) * scaleY])
  return Math.abs(local.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = local[(index + 1) % local.length]
    return sum + x * nextY - y * nextX
  }, 0)) / 2
}

function cornerNumber(line = '') {
  const number = Number(line.match(/^\s*(\d{1,3})(?:[.)])?\s+(?=\S)/)?.[1])
  return number >= 1 && number <= MAX_CORNERS ? number : null
}

function groupsIn(scans) {
  return scans.flatMap((rows) => {
    const groups = []
    let group = []
    for (const row of rows) {
      const number = cornerNumber(row.line)
      if (group.length && (number === 1 || row.geographic !== group[0].geographic)) {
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
    if (new Set(points.map(pointKey)).size !== points.length || !isNearby(points, geographic)) continue
    const area = estimatedArea(points, geographic)
    if (area < 10 || appearsTruncated({ points, geographic }, groups)) continue
    const key = points.map(pointKey).join(';')
    const score = group.reduce((sum, row) => sum + row.explicitDecimals, 0)
    tables.set(key, { points, geographic, area, score: Math.max(score, tables.get(key)?.score ?? 0) })
  }
  if (!tables.size) return { table: null, ambiguous: false }
  if (tables.size === 1) return { table: tables.values().next().value, ambiguous: false }
  const entries = [...tables.values()]
  if (Number(printedArea) > 0) {
    const matches = entries.filter(({ area }) => Math.abs(area - Number(printedArea)) <= Math.max(3, Number(printedArea) * .02))
    if (matches.length === 1) return { table: matches[0], ambiguous: false }
  }
  // Different OCR passes can disagree by a digit. Keep more precise readings only
  // when they describe the same parcel rather than picking a different table.
  entries.sort((a, b) => b.score - a.score)
  const [best, runnerUp] = entries
  if (best.score > runnerUp.score && entries.every((entry) =>
    entry.geographic === best.geographic && entry.points.length === best.points.length
      && entry.points.every((point, i) => closePoint(point, best.points[i], best.geographic)))) {
    return { table: best, ambiguous: false }
  }
  return { table: null, ambiguous: true }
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
