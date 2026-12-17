import type { LoopPreset } from './sources.js'

/** Every word the Loop blocks show in the editor. English by default; override any of them. */
export interface LoopLabels {
  category: string
  loop: string
  loopImage: string
  source: string
  chooseSource: string
  preset: string
  presets: Record<LoopPreset, string>
  limit: string
  order: string
  orderDefault: string
  orderRandom: string
  /** `{field}` is replaced by the field's label. */
  orderAsc: string
  orderDesc: string
  /** Added to a field's label in the Insert field list. */
  variants: { weekday: string; day: string; time: string; alt: string; url: string }
  emptyText: string
  /** The button under a text field of a block inside a Loop. */
  insertField: string
  /** `{count}` is replaced by the number. */
  records: string
  loading: string
  loadFailed: string
  imageSrc: string
  imageAlt: string
  aspectRatio: string
  fit: string
  fitCover: string
  fitContain: string
}

export const DEFAULT_LOOP_LABELS: LoopLabels = {
  category: 'Collections',
  loop: 'Loop',
  loopImage: 'Record Image',
  source: 'Source',
  chooseSource: 'Choose a source',
  preset: 'Records',
  presets: { all: 'All', upcoming: 'Upcoming', past: 'Past' },
  limit: 'Maximum',
  order: 'Order',
  orderDefault: 'Automatic',
  orderRandom: 'Random (new on every visit)',
  orderAsc: '{field} ↑ (A–Z, earliest first)',
  orderDesc: '{field} ↓ (Z–A, latest first)',
  variants: { weekday: 'with weekday', day: 'date only', time: 'time only', alt: 'alt text', url: 'Link' },
  emptyText: 'Text when there are none',
  insertField: '+ Insert field',
  records: '{count} records',
  loading: 'Loading…',
  loadFailed: 'Could not load the records',
  imageSrc: 'Image URL or placeholder',
  imageAlt: 'Alt text',
  aspectRatio: 'Aspect ratio',
  fit: 'Fit',
  fitCover: 'Fill',
  fitContain: 'Fit inside',
}

export type LoopLabelOverrides = Partial<Omit<LoopLabels, 'presets' | 'variants'>> & {
  presets?: Partial<LoopLabels['presets']>
  variants?: Partial<LoopLabels['variants']>
}

export function mergeLoopLabels(overrides: LoopLabelOverrides = {}): LoopLabels {
  return {
    ...DEFAULT_LOOP_LABELS,
    ...overrides,
    presets: { ...DEFAULT_LOOP_LABELS.presets, ...overrides.presets },
    variants: { ...DEFAULT_LOOP_LABELS.variants, ...overrides.variants },
  }
}
