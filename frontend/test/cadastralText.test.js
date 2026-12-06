import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseTable, parseCoordinateLine, plausiblePartial, readMetadata } from '../src/cadastralText.js'

const parcel = [
  '1  §12340.00 4987654,50 20.00',
  '2  51236000 498765450 25.00',
  '3  512360.00 4987679.50 20.00',
  '4  512340.00 4987679.50 25.00',
]

const otherParcel = [
  '1  512370 4987654',
  '2  512390 4987654',
  '3  512390 4987674',
  '4  512370 4987674',
]

const parse = (lines) => lines.map((line) => ({ ...parseCoordinateLine(line), line }))

test('normalizes scanned UTM cells and recovers row punctuation', () => {
  const { table } = chooseTable([parse(parcel)], '500')
  assert.equal(table.area, 500)
  assert.deepEqual(table.points[0], ['512340.00', '4987654.50'])
  assert.deepEqual(table.points[1], ['512360.00', '4987654.50'])
  assert.deepEqual(parseCoordinateLine('4987654 512340').point, ['512340', '4987654'])
  assert.deepEqual(parseCoordinateLine('1  S1234000  $28765450  20.00').point, ['512340.00', '5287654.50'])
  assert.deepEqual(parseCoordinateLine('1 512340, 4987654').point, ['512340', '4987654'])
})

test('recognizes decimal longitude and latitude in both column orders', () => {
  assert.deepEqual(parseCoordinateLine('4  47,802234   105.123456'), {
    point: ['105.123456', '47.802234'],
    geographic: true,
    explicitDecimals: 2,
  })
  assert.equal(parseCoordinateLine('Other details 50000 / 1234'), null)
})

test('reads a numbered table of internal meters and the OCR spelling of square meters', () => {
  const lines = ['P1 0.00 0.00', 'P2 32,00 0.00', 'P3 32.00 24.00', 'P4 0.00 24.00']
  assert.equal(parseCoordinateLine(lines[1]), null)
  const rows = lines.map((line) => ({ ...parseCoordinateLine(line, true), line }))
  const meta = readMetadata('Tan6ait 768 m?\n3yyH X (m)\nXo#a Y (m)')
  assert.deepEqual(meta, { epsg: '', printedArea: '768', local: true })
  const { table } = chooseTable([rows], meta.printedArea)
  assert.equal(table.area, 768)
  assert.equal(table.local, true)
  assert.deepEqual(table.points[1], ['32.00', '0.00'])
})

test('does not silently choose between multiple plots without matching area', () => {
  const scans = [parse(parcel), parse(otherParcel)]
  assert.deepEqual(chooseTable(scans, ''), { table: null, ambiguous: true })
  assert.equal(chooseTable(scans, '500').table.area, 500)
})

test('keeps numbered partial rows aligned and leaves unknown cells blank', () => {
  assert.deepEqual(plausiblePartial(parse([parcel[0], parcel[2]])), [
    ['512340.00', '4987654.50'], ['', ''], ['512360.00', '4987679.50'], ['', ''],
  ])
  assert.equal(plausiblePartial(parse([parcel[0], parcel[2].slice(2)])), null)
})

const pentagon = [
  '1 512340 4987650',
  '2 512360 4987650',
  '3 512365 4987670',
  '4 512360 4987675',
  '5 512340 4987675',
]

test('keeps all five corners even if an OCR pass stopped at four', () => {
  const { table } = chooseTable([parse(pentagon.slice(0, 4)), parse(pentagon)], '')
  assert.equal(table.points.length, 5)
  assert.deepEqual(table.points.at(-1), ['512340', '4987675'])
})

test('leaves a missed corner blank instead of accepting a truncated polygon', () => {
  const partial = parse(pentagon.filter((_, index) => index !== 3))
  assert.equal(chooseTable([parse(pentagon.slice(0, 4)), partial], '').table, null)
  assert.deepEqual(plausiblePartial(partial)[3], ['', ''])
  assert.equal(plausiblePartial(partial).length, 5)
})

test('keeps separate tables separate and allows a complete triangle', () => {
  const parsed = parse([...pentagon, ...otherParcel])
  assert.equal(chooseTable([parsed], '').ambiguous, true)
  assert.equal(chooseTable([parse(pentagon.slice(0, 3))], '').table.points.length, 3)
})

test('reads a printed area and a UTM or EPSG code without guessing the zone', () => {
  assert.deepEqual(readMetadata('WGS84/UTM 47N\nТалбайн хэмжээ: 500 м²'), { epsg: '32647', printedArea: '500' })
  assert.deepEqual(readMetadata('EPSG: 4326\nArea 450,5 square metres'), { epsg: '4326', printedArea: '450.5' })
  assert.deepEqual(readMetadata('WGS84\nLength: 22,5 metres'), { epsg: '', printedArea: '' })
  assert.deepEqual(readMetadata('WGS84/UTM 48N\nTanbanH xamx3s: 3797 ksagpar MeTp'), { epsg: '32648', printedArea: '3797' })
})
