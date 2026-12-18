import { ownPreset, type LoopBuiltInPreset, type LoopSourceDefinition } from './sources.js'

/** Every word the Loop blocks show in the editor. English by default; override any of them. */
export interface LoopLabels {
  category: string
  loop: string
  loopImage: string
  source: string
  chooseSource: string
  preset: string
  /**
   * The built-in presets, plus any of a source's own by name, which otherwise
   * show the preset's `label`.
   */
  presets: Record<LoopBuiltInPreset, string> & { [name: string]: string | undefined }
  limit: string
  order: string
  orderDefault: string
  orderRandom: string
  /**
   * The two directions of a sort field, by its type. `{field}` is replaced by
   * the field's label. Text (and choices) A–Z, dates earliest or latest first,
   * numbers lowest or highest first.
   */
  orderAsc: string
  orderDesc: string
  orderEarliest: string
  orderLatest: string
  orderLowest: string
  orderHighest: string
  /** Added to a field's label in the Insert field list. */
  variants: { weekday: string; day: string; time: string; alt: string; url: string }
  emptyText: string
  showMore: string
  showMoreNo: string
  showMoreText: string
  showMoreCard: string
  moreText: string
  moreVariant: string
  /** The button's text on the page until the editor changes it. */
  moreTextDefault: string
  /** In the canvas caption. `{count}` is replaced by the number. */
  moreCount: string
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
  orderAsc: '{field}, A–Z',
  orderDesc: '{field}, Z–A',
  orderEarliest: '{field}, earliest first',
  orderLatest: '{field}, latest first',
  orderLowest: '{field}, lowest first',
  orderHighest: '{field}, highest first',
  variants: { weekday: 'with weekday', day: 'date only', time: 'time only', alt: 'alt text', url: 'Link' },
  emptyText: 'Text when there are none',
  showMore: '"Show more" button',
  showMoreNo: 'No',
  showMoreText: 'As text after the records',
  showMoreCard: 'As a card, the size of a record',
  moreText: 'Button text',
  moreVariant: 'Button style',
  moreTextDefault: 'Show more',
  moreCount: '{count} more behind the button',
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

/** The two order options of a sort field, ascending first, worded for its type. */
export function orderOptions(labels: LoopLabels, field: { value: string; label: string; kind?: string }): { label: string; value: string }[] {
  const [up, down] =
    field.kind === 'date' ? [labels.orderEarliest, labels.orderLatest]
    : field.kind === 'number' ? [labels.orderLowest, labels.orderHighest]
    : [labels.orderAsc, labels.orderDesc]
  return [
    { label: up.replace('{field}', field.label), value: `asc:${field.value}` },
    { label: down.replace('{field}', field.label), value: `desc:${field.value}` },
  ]
}

/** What the editor calls a preset: its label override, its own `label`, or its name. */
export function presetLabel(labels: LoopLabels, source: LoopSourceDefinition | undefined, name: string): string {
  const override = Object.hasOwn(labels.presets, name) ? labels.presets[name] : undefined
  return override ?? (source && ownPreset(source, name)?.label) ?? name
}

export function mergeLoopLabels(overrides: LoopLabelOverrides = {}): LoopLabels {
  return {
    ...DEFAULT_LOOP_LABELS,
    ...overrides,
    presets: { ...DEFAULT_LOOP_LABELS.presets, ...overrides.presets },
    variants: { ...DEFAULT_LOOP_LABELS.variants, ...overrides.variants },
  }
}
