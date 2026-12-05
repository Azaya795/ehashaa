// Shared constants used by several components.
export const TYPE_INFO = {
  house: { label: 'Байшин', color: '#e07a5f' },
  garage: { label: 'Гараж', color: '#8d99ae' },
  parking: { label: 'Зогсоол', color: '#f2cc8f' },
  green: { label: 'Ногоон', color: '#81b29a' },
}

export const DEFAULT_OBJECTS = [
  { type: 'house', enabled: true, width: 10, length: 12 },
  { type: 'garage', enabled: true, width: 4, length: 6 },
  { type: 'parking', enabled: true, width: 5, length: 5 },
  { type: 'green', enabled: true, width: 8, length: 8 },
]

export const AI_NAMES = { claude: 'Claude', gemini: 'Gemini' }

export const STREET_SIDES = [
  { value: 'top', label: 'Дээд' },
  { value: 'bottom', label: 'Доод' },
  { value: 'left', label: 'Зүүн' },
  { value: 'right', label: 'Баруун' },
]

// Typical house footprints from UCS 1101C reference designs (50-130 m²).
export const HOUSE_PRESETS = [
  { label: '50 м²', width: 8, length: 6.3 },
  { label: '60 м²', width: 8, length: 7.5 },
  { label: '80 м²', width: 10, length: 8 },
  { label: '100 м²', width: 10, length: 10 },
  { label: '130 м²', width: 13, length: 10 },
]

export const STATUS_INFO = {
  pass: { icon: '✅', label: 'Хангасан' },
  fail: { icon: '❌', label: 'Зөрчилтэй' },
  info: { icon: 'ℹ️', label: 'Мэдээлэл' },
  not_checked: { icon: '➖', label: 'Шалгаагүй' },
}
