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
