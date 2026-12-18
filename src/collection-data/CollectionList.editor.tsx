'use client'

import { useRef, type ReactNode } from 'react'
import type { ComponentConfig, Fields, Plugin } from '@puckeditor/core'
import type { PuckIntegration } from '../config/merge.js'
import { configureEditor, type EditorSetup } from '../editor/integration.js'
import { CollectionList, listFields, type CollectionListProps } from './CollectionList.js'
import { ListCanvas, selectStyle, setupCollections, useSource, type Descriptions, type EditorOptions } from './preview.js'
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
  let request: Promise<Descriptions> | undefined
  const options: EditorOptions = {
    url, labels, contentLocale: input.contentLocale,
    describe() {
      return request ??= fetch(url + '/fields', { credentials: 'include' }).then(async (response) => {
        if (!response.ok) throw new Error(labels.loadFailed)
        return (await response.json() as { sources: Descriptions }).sources
      }).catch((error) => { request = undefined; throw error })
    },
  }

  const fields = (sources: Descriptions, slug: string): Fields<CollectionListProps> => {
    const source = Object.hasOwn(sources, slug) ? sources[slug] : undefined
    return {
      source: { type: 'select', label: labels.source, options: [
        { value: '', label: labels.chooseSource },
        ...Object.entries(sources).map(([value, s]) => ({ value, label: s.label })),
      ] },
      preset: { type: 'select', label: labels.preset, options:
        (source?.presets ?? [{ value: 'all', label: labels.presets.all }]).map(({ label, value }) =>
          ({ value, label: Object.hasOwn(labels.presets, value) ? labels.presets[value] ?? label : label })) },
      limit: { type: 'number', label: labels.limit, min: 1, max: source?.maxRecords },
      order: { type: 'select', label: labels.order, options: [
        { label: labels.orderDefault, value: 'default' },
        ...(source?.orders ?? []),
        ...(source?.sortable ?? []).flatMap((field) => orderOptions(labels, field)),
      ] },
      emptyText: { type: 'text', label: labels.emptyText },
      ...listFields,
    }
  }
  const editor: ComponentConfig<CollectionListProps> = {
    ...CollectionList,
    label: labels.list,
    fields: fields({}, ''),
    resolveFields: async ({ props }) => {
      try { return fields(await options.describe(), props.source) }
      catch { return { ...fields({}, ''), source: { type: 'select', label: labels.loadFailed, options: [] } } }
    },
    resolveData: (data, { trigger, lastData }) => {
      if (trigger === 'replace' && lastData && lastData.props.source !== data.props.source) {
        return { props: { ...data.props, preset: 'all', order: 'default' } }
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
