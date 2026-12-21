/** Every word the collection lists show in the editor. English by default; override any of them. */
export interface CollectionLabels {
  category: string
  list: string
  source: string
  chooseSource: string
  preset: string
  /**
   * The built-in presets, plus any of a source's own by name, which otherwise
   * show the preset's `label`.
   */
  presets: Record<'all', string> & { [name: string]: string | undefined }
  limit: string
  order: string
  orderDefault: string
  sample: string
  shuffle: string
  layout: string
  blocks: string
  inline: string
  itemText: string
  itemLink: string
  separator: string
  /** How inline records are joined: a separator, or the site's words for "and" and "or". */
  join: string
  joinSeparator: string
  joinAnd: string
  joinOr: string
  prefix: string
  suffix: string
  textSize: string
  textColor: string
  /** The text size option that keeps the surrounding text's size. */
  inherit: string
  display: string
  showMore: string
  allAtOnce: string
  initiallyVisible: string
  perClick: string
  moreLabel: string
  moreVariant: string
  morePlacement: string
  below: string
  item: string
  related: string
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
  variants: { weekday: string; day: string; time: string; alt: string; url: string; html: string }
  emptyText: string
  fromRecord: string
  fixedImage: string
  nested: string
  /** The button under a text field of a block inside a list. */
  insertField: string
  /** `{count}` is replaced by the number. */
  records: string
  oneRecord: string
  loading: string
  loadFailed: string
  /** The Rich Text menu's list of a record's fields, as text at the cursor. */
  insertRecordField: string
  /** The same list's group of rich text fields, placed whole as a block. */
  insertRecordContent: string
}

export const DEFAULT_COLLECTION_LABELS: CollectionLabels = {
  category: 'Collections',
  list: 'Collection List',
  source: 'Source',
  chooseSource: 'Choose a source',
  preset: 'Records',
  presets: { all: 'All' },
  limit: 'Maximum records',
  sample: 'Random selection on page render',
  shuffle: 'Shuffle selected records per visit',
  layout: 'Layout',
  blocks: 'Blocks',
  inline: 'Inline',
  itemText: 'Item text',
  itemLink: 'Item link (optional)',
  separator: 'Separator',
  join: 'Join records with',
  joinSeparator: 'Separator',
  joinAnd: 'Commas and “and”',
  joinOr: 'Commas and “or”',
  prefix: 'Text before the list',
  suffix: 'Text after the list',
  textSize: 'Text size',
  textColor: 'Text color',
  inherit: 'Same as surrounding text',
  display: 'Display records',
  showMore: 'Show more',
  allAtOnce: 'All at once',
  initiallyVisible: 'Initially visible',
  perClick: 'Records per click',
  moreLabel: 'Button text',
  moreVariant: 'Button style',
  morePlacement: 'Button placement',
  below: 'Below the list',
  item: 'As a grid item',
  related: 'Linked to {source}',
  order: 'Order',
  orderDefault: 'Automatic',
  orderAsc: '{field}, A–Z',
  orderDesc: '{field}, Z–A',
  orderEarliest: '{field}, earliest first',
  orderLatest: '{field}, latest first',
  orderLowest: '{field}, lowest first',
  orderHighest: '{field}, highest first',
  variants: { weekday: 'with weekday', day: 'date only', time: 'time only', alt: 'alt text', url: 'Link', html: 'whole text' },
  emptyText: 'Text when there are none',
  fromRecord: 'From record',
  fixedImage: 'Choose a fixed image',
  nested: 'Choose a source linked to the outer list or move this list outside it.',
  insertField: '+ Insert field',
  records: '{count} records',
  oneRecord: '1 record',
  loading: 'Loading…',
  loadFailed: 'Could not load the records',
  insertRecordField: 'Insert field',
  insertRecordContent: 'Whole rich text',
}

export type CollectionLabelOverrides = Partial<Omit<CollectionLabels, 'presets' | 'variants'>> & {
  presets?: Partial<CollectionLabels['presets']>
  variants?: Partial<CollectionLabels['variants']>
}

/** The two order options of a sort field, ascending first, worded for its type. */
export function orderOptions(labels: CollectionLabels, field: { value: string; label: string; kind?: string }): { label: string; value: string }[] {
  const [up, down] =
    field.kind === 'date' ? [labels.orderEarliest, labels.orderLatest]
    : field.kind === 'number' ? [labels.orderLowest, labels.orderHighest]
    : [labels.orderAsc, labels.orderDesc]
  return [
    { label: up.replace('{field}', field.label), value: `asc:${field.value}` },
    { label: down.replace('{field}', field.label), value: `desc:${field.value}` },
  ]
}

export function mergeCollectionLabels(overrides: CollectionLabelOverrides = {}): CollectionLabels {
  return {
    ...DEFAULT_COLLECTION_LABELS,
    ...overrides,
    presets: { ...DEFAULT_COLLECTION_LABELS.presets, ...overrides.presets },
    variants: { ...DEFAULT_COLLECTION_LABELS.variants, ...overrides.variants },
  }
}
