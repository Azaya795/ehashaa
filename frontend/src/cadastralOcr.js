import { createWorker, PSM } from 'tesseract.js'
import { chooseTable, chooseWorldTable, emptyCorners, matchesPrintedArea, parseCoordinateLine, plausiblePartial, readMetadata } from './cadastralText'
import { openImage } from './imageFile'

const FULL_IMAGE = [0, 0, 1, 1]
const PLACEMENT = { table: [0.68, 0.395, .26, .22], epsg: [0.68, .24, .19, .12], area: [.69, .758, .27, .105] }
const COMPACT_TABLE = [0.68, 0.414, .225, .147]
const LOWER_TABLE = [.67, .59, .32, .18]
const PAGE_REGIONS = [[.43, 0, .57, 1], [0, .49, 1, .51], [0, 0, .57, 1]]

function sourceCanvas(bitmap, rotation) {
  const canvas = document.createElement('canvas')
  const swap = rotation % 180 !== 0
  const scale = Math.min(1, 3300 / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.round((swap ? bitmap.height : bitmap.width) * scale)
  canvas.height = Math.round((swap ? bitmap.width : bitmap.height) * scale)
  const context = canvas.getContext('2d')
  context.imageSmoothingQuality = 'high'
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate(rotation * Math.PI / 180)
  context.drawImage(bitmap, -bitmap.width * scale / 2, -bitmap.height * scale / 2,
    bitmap.width * scale, bitmap.height * scale)
  return canvas
}

function prepare(image, region, target, contrast) {
  const [x, y, w, h] = region.map((n, i) => n * (i % 2 ? image.height : image.width))
  const scale = Math.min(8, target / Math.max(w, h))
  const margin = 22
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale) + margin * 2
  canvas.height = Math.round(h * scale) + margin * 2
  const context = canvas.getContext('2d', { willReadFrequently: contrast })
  context.imageSmoothingQuality = 'high'
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, x, y, w, h, margin, margin, w * scale, h * scale)
  if (contrast) enhanceContrast(context, canvas.width, canvas.height)
  return canvas
}

function enhanceContrast(context, width, height) {
  const image = context.getImageData(0, 0, width, height)
  const { data } = image
  const columns = width + 1
  const integral = new Uint32Array(columns * (height + 1))
  for (let y = 1; y <= height; y += 1) {
    let sum = 0
    for (let x = 1; x <= width; x += 1) {
      const pixel = ((y - 1) * width + x - 1) * 4
      sum += (data[pixel] * 77 + data[pixel + 1] * 150 + data[pixel + 2] * 29) >> 8
      integral[y * columns + x] = integral[(y - 1) * columns + x] + sum
    }
  }
  const radius = Math.max(9, Math.round(Math.max(width, height) / 105))
  for (let y = 0; y < height; y += 1) {
    const top = Math.max(0, y - radius), bottom = Math.min(height, y + radius + 1)
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1)
      const local = integral[bottom * columns + right] - integral[bottom * columns + left]
        - integral[top * columns + right] + integral[top * columns + left]
      const pixel = (y * width + x) * 4
      const gray = (data[pixel] * 77 + data[pixel + 1] * 150 + data[pixel + 2] * 29) >> 8
      const value = gray < local / ((right - left) * (bottom - top)) - 11 ? 0 : 255
      data[pixel] = data[pixel + 1] = data[pixel + 2] = value
    }
  }
  context.putImageData(image, 0, 0)
}

function scanRows(data) {
  const words = (data.blocks ?? []).flatMap((block) => block.paragraphs)
    .flatMap((paragraph) => paragraph.lines).flatMap((line) => line.words)
    .filter(({ text }) => /\d/.test(text))
    .map(({ bbox, text }) => ({ ...bbox, text, y: (bbox.y0 + bbox.y1) / 2, h: bbox.y1 - bbox.y0 }))
    .sort((a, b) => a.y - b.y)
  const rows = []
  for (const word of words) {
    const last = rows.at(-1)
    if (last && Math.abs(word.y - last[0].y) < Math.max(4, last[0].h * .62)) last.push(word)
    else rows.push([word])
  }
  const horizontalLines = rows.map((row) => row.sort((a, b) => a.x0 - b.x0).map(({ text }) => text).join(' '))
  return [data.text.split('\n'), horizontalLines].map((lines) => lines.flatMap((line) => {
    const parsed = parseCoordinateLine(line, true)
    return parsed ? [{ ...parsed, line }] : []
  }))
}

function mergeMetadata(current, next) {
  return { epsg: current.epsg || next.epsg, printedArea: current.printedArea || next.printedArea,
    local: current.local || next.local }
}

function report(scans, meta) {
  const projected = scans.map((rows) => rows.filter(({ local }) => !local))
  const world = chooseWorldTable(projected, meta)
  const metric = !world.table && !world.ambiguous && meta.local && !meta.epsg
  const candidates = metric ? scans.map((rows) => rows.filter(({ local }) => local)) : projected
  const { table, ambiguous } = metric ? chooseTable(candidates, meta.printedArea) : world
  const partial = candidates.map(plausiblePartial).filter(Boolean).sort((a, b) => b.length - a.length)[0]
  const corners = table?.points ?? (ambiguous ? null : partial) ?? emptyCorners()
  const matchesArea = table && meta.printedArea && matchesPrintedArea(table.area, meta.printedArea)
  return {
    corners,
    epsg: table?.geographic ? '4326' : table?.local || (metric && partial) ? 'local' : meta.epsg,
    printedArea: meta.printedArea,
    estimatedArea: table?.area,
    status: table ? (meta.printedArea && !matchesArea ? 'area_mismatch' : 'complete')
      : ambiguous ? 'ambiguous' : partial ? 'partial' : 'unreadable',
  }
}

export async function readCadastralNumbers(file, { region, rotation = 0, signal, onProgress = () => {} } = {}) {
  const root = new URL('ocr/', new URL(import.meta.env.BASE_URL, document.baseURI)).href
  const bitmap = await openImage(file)
  let worker
  let timeout
  let rejectScan
  let closed = false
  const failed = new Promise((_, reject) => { rejectScan = reject })
  const abort = () => rejectScan(new Error('OCR cancelled'))
  try {
    signal?.throwIfAborted()
    if (Math.min(bitmap.width, bitmap.height) < 180) return report([], {})
    timeout = setTimeout(() => rejectScan(new Error('OCR timed out')), 45000)
    signal?.addEventListener('abort', abort, { once: true })
    let source = sourceCanvas(bitmap, rotation)
    const startup = createWorker('eng', 1, {
      workerPath: root + 'worker.min.js',
      corePath: root + 'tesseract-core-lstm.wasm.js',
      langPath: root.slice(0, -1),
      workerBlobURL: false,
      errorHandler: (error) => rejectScan(new Error(String(error))),
    })
    startup.then((started) => { if (closed) started.terminate() }, () => {})
    worker = await Promise.race([startup, failed])
    const scan = async (area, mode, target, contrast = false) => {
      await Promise.race([worker.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1', user_defined_dpi: '200' }), failed])
      return (await Promise.race([
        worker.recognize(prepare(source, area, target, contrast), { rotateAuto: area === FULL_IMAGE }, { text: true, blocks: true }), failed,
      ])).data
    }
    onProgress('Хүснэгт болон солбицлын код хайж байна…')
    const page = await scan(FULL_IMAGE, PSM.AUTO, 2300)
    let meta = readMetadata(page.text)
    let scans = region ? [] : scanRows(page)
    if (!region && !rotation && source.height > source.width && !meta.epsg && scans.every((rows) => rows.length < 2)) {
      const original = source
      const originalScans = scans
      for (const angle of [90, 270]) {
        source = sourceCanvas(bitmap, angle)
        const oriented = await scan(FULL_IMAGE, PSM.AUTO, 2300)
        const orientedMeta = readMetadata(oriented.text)
        const orientedScans = scanRows(oriented)
        if (orientedMeta.epsg || orientedScans.some((rows) => rows.length >= 2)) {
          scans = orientedScans
          meta = orientedMeta
          break
        }
      }
      if (scans === originalScans) source = original
    }
    if (region) {
      const crop = await scan(region, PSM.SINGLE_BLOCK, 1650)
      scans.push(...scanRows(crop))
      meta = mergeMetadata(meta, readMetadata(crop.text))
    }
    const addPrintedArea = async () => {
      if (meta.printedArea || !meta.epsg) return
      const footer = await scan(PLACEMENT.area, PSM.SINGLE_BLOCK, 1100)
      meta = mergeMetadata(meta, readMetadata(footer.text))
    }
    const result = report(scans, meta)
    if (result.status === 'complete' && result.epsg) {
      await addPrintedArea()
      return report(scans, meta)
    }

    onProgress('Бүдэг тоо, аравтын цэгийг дахин шалгаж байна…')
    const stronger = await scan(region ?? FULL_IMAGE, region ? PSM.SINGLE_BLOCK : PSM.SPARSE_TEXT, region ? 1650 : 2400, true)
    scans.push(...scanRows(stronger))
    meta = mergeMetadata(meta, readMetadata(stronger.text))
    const withContrast = report(scans, meta)
    if (region || (withContrast.status === 'complete' && withContrast.epsg)) {
      await addPrintedArea()
      return report(scans, meta)
    }

    // Older eGazar prints use consistent positions. This extra pass improves
    // small print when the general page scan has already found the EPSG field.
    const header = await scan(PLACEMENT.epsg, PSM.SINGLE_BLOCK, 540)
    const templateMeta = readMetadata(header.text)
    if ((meta.epsg || templateMeta.epsg) && (!templateMeta.epsg || !meta.epsg || meta.epsg === templateMeta.epsg)) {
      meta = mergeMetadata(meta, templateMeta)
      await addPrintedArea()
      const field = await scan(PLACEMENT.table, PSM.SINGLE_BLOCK, 1300)
      scans.push(...scanRows(field))
      if (meta.printedArea && report(scans, meta).status !== 'complete') {
        const compact = await scan(COMPACT_TABLE, PSM.SINGLE_BLOCK, 1300)
        const compactRows = scanRows(compact)
        // A tighter crop can sharpen small print. Keep it only when its full
        // polygon agrees with the area on the document.
        if (report(compactRows, meta).status === 'complete') scans.push(...compactRows)
      }
      if (report(scans, meta).status !== 'complete') {
        const contrastField = await scan(PLACEMENT.table, PSM.SINGLE_BLOCK, 1300, true)
        scans.push(...scanRows(contrastField))
      }
    }
    if (report(scans, meta).status !== 'complete') {
      const lower = await scan(LOWER_TABLE, PSM.SINGLE_BLOCK, 1300)
      scans.push(...scanRows(lower))
      meta = mergeMetadata(meta, readMetadata(lower.text))
    }
    if (report(scans, meta).status !== 'complete') {
      onProgress('Жижиг бичвэртэй хэсгүүдийг томруулж уншиж байна…')
      for (const area of PAGE_REGIONS) {
        const detail = await scan(area, PSM.SPARSE_TEXT, 1950)
        scans.push(...scanRows(detail))
        meta = mergeMetadata(meta, readMetadata(detail.text))
        const next = report(scans, meta)
        if (next.status === 'complete' && next.epsg) break
      }
    }
    return report(scans, meta)
  } finally {
    closed = true
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
    bitmap.close?.()
    if (worker) await worker.terminate()
  }
}
