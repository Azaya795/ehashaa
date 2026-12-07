// Shared constants used by several components.
export const TYPE_INFO = {
  house: { label: 'Байшин', color: '#c48466' },
  garage: { label: 'Гараж', color: '#8c9b97' },
  parking: { label: 'Зогсоол', color: '#c9cbc5' },
  green: { label: 'Зүлэг', color: '#9ebc69' },
  ger: { label: 'Гэр', color: '#d9c5a8' },
  greenhouse: { label: 'Хүлэмж', color: '#7dada4' },
  toilet: { label: 'Модон жорлон', color: '#91664c' },
  garden: { label: 'Ногооны талбай', color: '#80934e' },
  waste: { label: 'Ангилан ялгах сав', color: '#bc944e' },
  playground: { label: 'Тоглоомын талбай', color: '#e1ae7c' },
  basketball: { label: 'Сагсны талбай', color: '#648caa' },
  tank: { label: 'Усны нөөц сав', color: '#4a9c9a' },
  well: { label: 'Худаг', color: '#3f7fb0' },
}

export const GATE_INFO = {
  vehicle: { label: 'Машины гол хаалга', color: '#295749' },
  pedestrian: { label: 'Явган хүний хаалга', color: '#a87732' },
}

export const TOILET_APRON = .5

export const DEFAULT_OBJECTS = [
  { type: 'house', enabled: true, width: 10, length: 12 },
  { type: 'garage', enabled: true, width: 4, length: 6 },
  { type: 'green', enabled: true, width: 8, length: 8 },
  { type: 'garden', enabled: false, width: 5, length: 8 },
  { type: 'ger', enabled: false, width: 5, length: 5 },
  { type: 'greenhouse', enabled: false, width: 3, length: 6 },
  { type: 'toilet', enabled: false, width: 1.2, length: 1.5 },
  { type: 'well', enabled: false, width: 1.5, length: 1.5 },
  { type: 'waste', enabled: false, width: 1.5, length: 1.5 },
  { type: 'playground', enabled: false, width: 4, length: 5 },
  { type: 'basketball', enabled: false, width: 7, length: 9 },
]

export const SUGGESTED_TYPES = ['waste', 'playground', 'basketball']

export function replaceObject(objects, updated) {
  return objects.map((item) => item.type === updated.type ? updated : item)
}

export const IMPORT_RETRY = 'Зургийг таньж чадсангүй. Илүү чанартай зураг оруулаад дахин уншуулна уу.'

export const SLOPE_LABELS = {
  preferred: 'Маш тохиромжтой', suitable: 'Тохиромжтой', unsuitable: 'Тохиромжгүй',
  very_unsuitable: 'Нэн тохиромжгүй', above_range: 'Нэн налуу · стандартын ангиллаас давсан',
}

export const AI_NAMES = { claude: 'Claude', gemini: 'Gemini' }

export const STREET_SIDES = [
  { value: 'top', label: 'Дээд' },
  { value: 'bottom', label: 'Доод' },
  { value: 'left', label: 'Зүүн' },
  { value: 'right', label: 'Баруун' },
]

export const STATUS_INFO = {
  pass: { label: 'Хангасан' },
  fail: { label: 'Зөрчилтэй' },
  info: { label: 'Мэдээлэл' },
  not_checked: { label: 'Шалгаагүй' },
}
