import { createWorker, PSM } from 'tesseract.js'
import { chooseTable, emptyCorners, parseCoordinateLine, plausiblePartial, readMetadata } from './cadastralText'

const FULL_IMAGE = [0, 0, 1, 1]
const PLACEMENT = { table: [0.68, 0.395, .26, .22], epsg: [0.68, .24, .19, .12], area: [.69, .758, .27, .105] }
const COMPACT_TABLE = [0.68, 0.414, .225, .147]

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
    const parsed = parseCoordinateLine(line)
    return parsed ? [{ ...parsed, line }] : []
  }))
}

function mergeMetadata(current, next) {
  return { epsg: current.epsg || next.epsg, printedArea: current.printedArea || next.printedArea }
}

function report(scans, meta) {
  const { table, ambiguous } = chooseTable(scans, meta.printedArea)
  const partial = scans.map(plausiblePartial).filter(Boolean).sort((a, b) => b.length - a.length)[0]
  const corners = table?.points ?? (ambiguous ? null : partial) ?? emptyCorners()
  const matchesArea = table && meta.printedArea && Math.abs(table.area - Number(meta.printedArea)) <= Math.max(3, Number(meta.printedArea) * .02)
  return {
    corners,
    epsg: table?.geographic ? '4326' : meta.epsg,
    printedArea: meta.printedArea,
    status: table ? (meta.printedArea && !matchesArea ? 'area_mismatch' : 'complete') : ambiguous ? 'ambiguous' : 'partial',
  }
}

export async function readCadastralNumbers(file, { region, rotation = 0, onProgress = () => {} } = {}) {
  const root = new URL(import.meta.env.BASE_URL + 'ocr/', window.location.origin).href
  const bitmap = await createImageBitmap(file)
  let worker
  try {
    let source = sourceCanvas(bitmap, rotation)
    worker = await createWorker('eng', 1, {
      workerPath: root + 'worker.min.js',
      corePath: root + 'tesseract-core-lstm.wasm.js',
      langPath: root.slice(0, -1),
      workerBlobURL: false,
    })
    const scan = async (area, mode, target, contrast = false) => {
      await worker.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1', user_defined_dpi: '200' })
      return (await worker.recognize(prepare(source, area, target, contrast), { rotateAuto: true }, { text: true, blocks: true })).data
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
    return report(scans, meta)
  } finally {
    bitmap.close()
    if (worker) await worker.terminate()
  }
}
