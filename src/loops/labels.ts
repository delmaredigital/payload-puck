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
  emptyText: string
  placeholders: string
  placeholdersHelp: string
  noPlaceholders: string
  copied: string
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
  emptyText: 'Text when there are none',
  placeholders: 'Placeholders',
  placeholdersHelp: 'Type these into any text, link or image URL inside the template. Click one to copy it.',
  noPlaceholders: 'Choose a source to see its placeholders.',
  copied: 'Copied',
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

export type LoopLabelOverrides = Partial<Omit<LoopLabels, 'presets'>> & { presets?: Partial<LoopLabels['presets']> }

export function mergeLoopLabels(overrides: LoopLabelOverrides = {}): LoopLabels {
  return { ...DEFAULT_LOOP_LABELS, ...overrides, presets: { ...DEFAULT_LOOP_LABELS.presets, ...overrides.presets } }
}
