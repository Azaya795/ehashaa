// Shared constants used by several components.
export const TYPE_INFO = {
  house: { label: 'Байшин', color: '#c48466' },
  garage: { label: 'Гараж', color: '#8c9b97' },
  parking: { label: 'Зогсоол', color: '#d5c5a5' },
  green: { label: 'Ногоон талбай', color: '#a0b07b' },
  ger: { label: 'Гэр', color: '#d9c5a8' },
  greenhouse: { label: 'Хүлэмж', color: '#7dada4' },
  toilet: { label: 'Модон жорлон', color: '#91664c' },
}

export const GATE_INFO = {
  vehicle: { label: 'Машины гол хаалга', color: '#295749' },
  pedestrian: { label: 'Явган хүний хаалга', color: '#a87732' },
}

export const TOILET_APRON = .5

export const DEFAULT_OBJECTS = [
  { type: 'house', enabled: true, width: 10, length: 12 },
  { type: 'garage', enabled: true, width: 4, length: 6 },
  { type: 'parking', enabled: true, width: 5, length: 5 },
  { type: 'green', enabled: true, width: 8, length: 8 },
  { type: 'ger', enabled: false, width: 5, length: 5 },
  { type: 'greenhouse', enabled: false, width: 3, length: 6 },
  { type: 'toilet', enabled: false, width: 1.2, length: 1.5 },
]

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
