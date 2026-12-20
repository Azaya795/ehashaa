// Sample yard shown before the user enters their own plot (landing page and empty workbench).
// 20 m frontage on the street (bottom edge), 35 m deep. Coordinates are meters, y grows toward the street.
import { insetPolygon } from './geo'

export const DEMO_BOUNDARY = [[0, 0], [20, 0], [20, 35], [0, 35]]

const rectangle = (type, x, y, width, length, extra = {}) => ({
  type, width, length, placed: true, polygon: [[x, y], [x + width, y], [x + width, y + length], [x, y + length]], ...extra,
})

export const DEMO_OBJECTS = [
  rectangle('house', 9, 7, 8, 8),
  rectangle('garage', 12, 24, 4, 6),
  rectangle('parking', 16.8, 24.5, 2.5, 5, { vehicles: 1 }),
  rectangle('green', 1, 8, 6.5, 14),
  rectangle('garden', 10, 17.5, 7, 4),
  rectangle('toilet', 1, 1, 1.2, 1.5),
  rectangle('well', 3, 29.5, 1.5, 1.5),
]

export const DEMO_GATES = [
  { kind: 'vehicle', edge: [3, 4], width_m: 3.5, start: [15.75, 35], end: [12.25, 35],
    clearance: [[15.75, 35], [12.25, 35], [12.25, 32], [15.75, 32]] },
  { kind: 'pedestrian', edge: [3, 4], width_m: 1, start: [10, 35], end: [9, 35],
    clearance: [[10, 35], [9, 35], [9, 33.5], [10, 33.5]] },
]

// Where a dwelling may stand: 3 m from the neighbours, 5 m from the street (R1, R3).
export const DEMO_ZONES = { house: [insetPolygon(DEMO_BOUNDARY, [3, 3, 5, 3])] }
