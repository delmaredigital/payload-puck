'use client'

import { useRef, type ReactNode } from 'react'
import type { ComponentConfig, Fields, Plugin } from '@puckeditor/core'
import type { PuckIntegration } from '../config/merge.js'
import { configureEditor, type EditorSetup } from '../editor/integration.js'
import { buttonVariantField, textSizeField } from '../fields/shared.js'
import { createColorPickerField } from '../fields/ColorPickerField.js'
import { inlineDefaults, normalizeColor } from './inline.js'
import { SAMPLE, SHUFFLE } from './ordering.js'
import { CollectionList, listFields, type CollectionListProps } from './CollectionList.js'
import { ListCanvas, selectStyle, setupCollections, useDescriptions, useParentSource, useSource, type CollectionMetadata, type Descriptions, type EditorOptions } from './preview.js'
import { mergeCollectionLabels, orderOptions, type CollectionLabelOverrides } from './labels.js'

export interface CollectionDataEditorOptions {
  apiPath?: string
  labels?: CollectionLabelOverrides
  /** Optional for standalone editors. Defaults to the Payload admin locale. */
  contentLocale?: string
}

type InputProps = {
  name: string
  children: ReactNode
  value: unknown
  onChange(value: string): void
  readOnly?: boolean
}

function fieldWithInsert(options: EditorOptions) {
  const { labels } = options
  return function InsertField({ children, value, name, onChange, readOnly }: InputProps) {
    const source = useSource(name, options)
    const box = useRef<HTMLDivElement>(null)
    if (!source || readOnly) return <>{children}</>
    const insert = (key: string) => {
      if (!key) return
      const input = box.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
      const text = typeof value === 'string' ? value : ''
      const start = input?.selectionStart ?? text.length
      const end = input?.selectionEnd ?? text.length
      const token = '{' + key + '}'
      onChange(text.slice(0, start) + token + text.slice(end))
      requestAnimationFrame(() => {
        input?.focus()
        input?.setSelectionRange(start + token.length, start + token.length)
      })
    }
    return <div ref={box}>
      {children}
      <select aria-label={labels.insertField} value="" onChange={(e) => insert(e.target.value)}
        style={{ ...selectStyle, marginTop: 6, color: 'var(--puck-color-azure-04, #0056a4)' }}>
        <option value="">{labels.insertField}</option>
        {source.placeholders.filter(({ variant }) => variant !== 'html').map(({ key, label, variant }) =>
          <option key={key} value={key}>
            {variant === 'url' ? labels.variants.url : variant ? label + ' · ' + labels.variants[variant] : label}
          </option>)}
      </select>
    </div>
  }
}

export function collectionDataPuckEditor(input: CollectionDataEditorOptions = {}): PuckIntegration {
  const url = (input.apiPath ?? '/api').replace(/\/$/, '') + '/puck-collection-data'
  const labels = mergeCollectionLabels(input.labels)
  let request: Promise<CollectionMetadata> | undefined
  const options: EditorOptions = {
    url, labels, contentLocale: input.contentLocale,
    describe() {
      return request ??= fetch(url + '/fields', { credentials: 'include' }).then(async (response) => {
        if (!response.ok) throw new Error(labels.loadFailed)
        return response.json() as Promise<CollectionMetadata>
      }).catch((error) => { request = undefined; throw error })
    },
  }

  function SourceSelect({ value, onChange, readOnly }: {
    value: string; onChange(value: string): void; readOnly?: boolean
  }) {
    const parent = useParentSource()
    const sources = useDescriptions(options)
    if (!sources) return <span>{labels.loading}</span>
    const choices = Object.entries(sources).filter(([, s]) => parent === undefined || s.parentSource === parent)
    return <label style={{ display: 'grid', gap: 8, fontSize: 14, fontWeight: 600 }}>
      {labels.source}
      {parent && <span>{labels.related.replace('{source}', sources[parent]?.label ?? parent)}</span>}
      <select aria-label={labels.source} style={selectStyle} disabled={readOnly} value={value || ''}
        onChange={(event) => onChange(event.target.value)}>
        <option value="">{labels.chooseSource}</option>
        {choices.map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
      </select>
      {parent !== undefined && !choices.length && <span>{labels.nested}</span>}
    </label>
  }
  const textColor = createColorPickerField({ label: labels.textColor })
  const sizes = textSizeField.type === 'select' ? textSizeField.options : []
  const fields = (sources: Descriptions, slug: string, more = false, layout?: string, join?: string): Fields<CollectionListProps> => {
    const inline = layout === 'inline'
    const source = Object.hasOwn(sources, slug) ? sources[slug] : undefined
    return {
      source: { type: 'custom', label: labels.source, render: SourceSelect },
      preset: { type: 'select', label: labels.preset, options:
        (source?.presets ?? [{ value: 'all', label: labels.presets.all }]).map(({ label, value }) =>
          ({ value, label: Object.hasOwn(labels.presets, value) ? labels.presets[value] ?? label : label })) },
      limit: { type: 'number', label: labels.limit, min: 1, max: source?.maxRecords },
      order: { type: 'select', label: labels.order, options: [
        { label: labels.orderDefault, value: 'default' },
        { label: labels.sample, value: SAMPLE },
        { label: labels.shuffle, value: SHUFFLE },
        ...(source?.orders ?? []),
        ...(source?.sortable ?? []).flatMap((field) => orderOptions(labels, field)),
      ] },
      layout: { type: 'radio', label: labels.layout, options: [
        // A missing layout is Blocks on older pages. Reflect its actual value
        // so opening the sidebar never writes new props to the template.
        { label: labels.blocks, value: layout === undefined ? undefined : 'blocks' },
        { label: labels.inline, value: 'inline' },
      ] },
      itemText: { type: 'text', label: labels.itemText, visible: inline },
      itemLink: { type: 'text', label: labels.itemLink, visible: inline },
      join: { type: 'select', label: labels.join, visible: inline, options: [
        { label: labels.joinSeparator, value: 'separator' }, { label: labels.joinAnd, value: 'and' }, { label: labels.joinOr, value: 'or' },
      ] },
      separator: { type: 'text', label: labels.separator, visible: inline && (join === undefined || join === 'separator') },
      prefix: { type: 'text', label: labels.prefix, visible: inline },
      suffix: { type: 'text', label: labels.suffix, visible: inline },
      textSize: { type: 'select', label: labels.textSize, visible: inline, options: [{ label: labels.inherit, value: '' }, ...sizes] },
      // Older lists have no color yet, and stored page data may hold anything: the picker only sees a valid color.
      textColor: { ...textColor, visible: inline, render: ({ name, id, value, onChange, readOnly }) => textColor.render({ field: textColor, name, id, value: normalizeColor(value), onChange, readOnly }) } as Fields<CollectionListProps>['textColor'],
      showMore: { type: 'radio', label: labels.display, options: [
        { label: labels.allAtOnce, value: 'no' }, { label: labels.showMore, value: 'yes' },
      ] },
      initiallyVisible: { type: 'number', min: 1, max: source?.maxRecords, label: labels.initiallyVisible, visible: more },
      perClick: { type: 'number', min: 1, max: source?.maxRecords, label: labels.perClick, visible: more },
      moreLabel: { type: 'text', label: labels.moreLabel, visible: more },
      moreVariant: { type: 'select', options: buttonVariantField.type === 'select' ? buttonVariantField.options : [], label: labels.moreVariant, visible: more },
      morePlacement: { type: 'select', label: labels.morePlacement, visible: more && !inline, options: [
        { value: 'below', label: labels.below }, { value: 'item', label: labels.item },
      ] },
      emptyText: { type: 'text', label: labels.emptyText },
      ...listFields,
    }
  }
  const editor: ComponentConfig<CollectionListProps> = {
    ...CollectionList,
    label: labels.list,
    defaultProps: { ...CollectionList.defaultProps!, moreLabel: labels.showMore },
    fields: fields({}, ''),
    resolveFields: async ({ props }) => {
      try { return fields((await options.describe()).sources, props.source, props.showMore === 'yes', props.layout, props.join) }
      catch { return { ...fields({}, '', props.showMore === 'yes', props.layout, props.join), source: { type: 'select', label: labels.loadFailed, options: [] } } }
    },
    resolveData: (data, { trigger, lastData }) => {
      if (trigger !== 'replace' || !lastData) return data
      if (lastData.props.source !== data.props.source) {
        return { props: { ...data.props, preset: 'all', order: 'default' } }
      }
      if (data.props.layout === 'inline' && lastData.props.layout !== 'inline' && data.props.separator === undefined) {
        return { props: { ...data.props, separator: inlineDefaults.separator } }
      }
      return data
    },
    render: (props) => {
      const Content = props.content
      if (!props.puck.isEditing) return <CollectionList.render {...props} />
      return <ListCanvas props={props} options={options}><Content /></ListCanvas>
    },
  }
  const insert = fieldWithInsert(options)
  const plugin: Plugin = {
    name: 'collection-data-insert',
    overrides: { fieldTypes: { text: insert, textarea: insert } },
  }
  const integration: PuckIntegration & EditorSetup = {
    name: 'collection-data',
    components: { CollectionList: editor },
    categories: { collections: { title: labels.category, components: ['CollectionList'] } },
    plugins: [plugin],
    [configureEditor]: (config) => config.components.CollectionList === editor ? setupCollections(config, options) : config,
  }
  return integration
}
