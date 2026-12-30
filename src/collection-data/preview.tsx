'use client'

import { createContext, createElement, useContext, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import type { ComponentConfig, Config, CustomField, Data, RichtextField } from '@puckeditor/core'
import { createUsePuck, RichTextMenu } from '@puckeditor/core'
import { LIST_CANVAS_CLASS } from '../components/layout/cardWidth.js'
import { RichTextEditorConfig } from '../components/typography/RichText.editor.js'
import { RichTextConfig } from '../components/typography/RichText.server.js'
import { CollectionSample } from '../fields/richtext/extensions/CollectionNodes.js'
import { RecordFieldSelect } from './richTextMenu.js'
import { overlayColors } from '../editor/overlayColors.js'
import { addPreviewLoader, EditorLocale, type PreviewConfig } from '../editor/integration.js'
import { inlineFormat, inlineGaps, inlineStyle } from './inline.js'
import { bindProps, inlineItem, listQuery, planCollectionData, type CollectionQuery, type CollectionRow } from './expand.js'
import type { CollectionBindings } from '../config/bindings.js'
import type { CollectionDataLimits } from './limits.js'
import type { CollectionLabels } from './labels.js'
import type { CollectionSourceDescription } from './query.js'

export type Descriptions = Record<string, CollectionSourceDescription>
export interface CollectionMetadata {
  sources: Descriptions
  limits?: Required<CollectionDataLimits>
  /** The plugin's formatting locale, for joining inline lists. */
  locale?: string
}
export interface EditorOptions {
  url: string
  labels: CollectionLabels
  contentLocale?: string
  describe: () => Promise<CollectionMetadata>
}

async function requestRows(options: EditorOptions, queries: CollectionQuery[], as: 'editor' | 'visitor', signal: AbortSignal, locale?: string) {
  if (!queries.length) return []
  const response = await fetch(options.url + '/rows', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ queries, as, contentLocale: options.contentLocale ?? locale }),
    signal,
  })
  if (!response.ok) throw new Error(options.labels.loadFailed)
  const { rows } = await response.json() as { rows: CollectionRow[][] }
  if (!Array.isArray(rows) || rows.length !== queries.length || !rows.every(Array.isArray)) throw new Error(options.labels.loadFailed)
  return rows
}

const usePuck = createUsePuck()
const Sample = createContext<CollectionRow | null | undefined>(undefined)

/** Puck already tracks the parent chain. Avoid scanning every block for every field. */
export function useSource(name: string, options: EditorOptions) {
  const slug = usePuck((state) => {
    const selected = state.selectedItem
    if (selected?.type === 'CollectionList' && (name === 'itemText' || name === 'itemLink')) {
      return String(selected.props.source ?? '')
    }
    if (!selected || !state.config.components[selected.type]?.collectionBindings?.[name]) return ''
    let parent = state.getParentById(selected.props.id)
    while (parent) {
      if (parent.type === 'CollectionList') return String(parent.props.source ?? '')
      parent = state.getParentById(parent.props.id)
    }
    return ''
  })
  const sources = useDescriptions(options, !!slug)
  return sources && Object.hasOwn(sources, slug) ? sources[slug] : undefined
}

export function useDescriptions(options: EditorOptions, enabled = true) {
  return useMetadata(options, enabled)?.sources
}

function useMetadata(options: EditorOptions, enabled: boolean | string) {
  const [metadata, setMetadata] = useState<CollectionMetadata | null>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    options.describe().then((value) => { if (active) setMetadata(value) }, () => { if (active) setMetadata(null) })
    return () => { active = false }
  }, [enabled, options])
  return metadata
}

export const selectStyle = {
  width: '100%', minWidth: 0, padding: '8px 10px', fontSize: 14, fontFamily: 'inherit',
  borderRadius: 4, border: '1px solid var(--theme-elevation-200, #ddd)',
  color: overlayColors.text, backgroundColor: overlayColors.inputBackground, cursor: 'pointer',
}

type MediaRender = CustomField<unknown>['render']

// Keep component and field identities stable across editor config rebuilds.
const mediaRenders = new WeakMap<EditorOptions, WeakMap<MediaRender, MediaRender>>()
const blockRenders = new WeakMap<CollectionBindings, WeakMap<ComponentConfig['render'], ComponentConfig['render']>>()

function wrapMedia(render: MediaRender, options: EditorOptions): MediaRender {
  let cache = mediaRenders.get(options)
  if (!cache) mediaRenders.set(options, cache = new WeakMap())
  const cached = cache.get(render)
  if (cached) return cached
  const wrapped: MediaRender = function RecordMedia(props) {
    const source = useSource(props.name, options)
    const images = source?.placeholders.filter((field) => field.variant === 'alt') ?? []
    const selected = (props.value as { collectionField?: string } | null)?.collectionField
    if (!images.length && !selected) return createElement(render, props)
    return <>
      {!selected && createElement(render, props)}
      <label style={{ display: 'grid', gap: 8, marginTop: 6, fontSize: 14, fontWeight: 600 }}>
        {props.field.label ?? 'Image'} · {options.labels.fromRecord}
        <select value={selected ?? ''} disabled={props.readOnly} style={selectStyle}
          onChange={(e) => props.onChange(e.target.value ? { collectionField: e.target.value } : null)}>
          <option value="">{options.labels.fixedImage}</option>
          {selected && !images.some(({ key }) => key === selected + '.alt') &&
            <option value={selected} disabled>{selected}</option>}
          {images.map(({ key, label }) => <option key={key} value={key.slice(0, -4)}>{label}</option>)}
        </select>
      </label>
    </>
  }
  cache.set(render, wrapped)
  return wrapped
}

type MenuRender = NonNullable<RichtextField['renderMenu']>
type MenuProps = Parameters<MenuRender>[0]
const menuRenders = new WeakMap<EditorOptions, Map<string, WeakMap<MenuRender, MenuRender>>>()
const PlainMenu: MenuRender = ({ children }) => <RichTextMenu>{children}</RichTextMenu>

/** Adds the record field list under a bound richtext field's menu. */
function wrapMenu(render: MenuRender | undefined, name: string, options: EditorOptions): MenuRender {
  const original = render ?? PlainMenu
  let byName = menuRenders.get(options)
  if (!byName) menuRenders.set(options, byName = new Map())
  let cache = byName.get(name)
  if (!cache) byName.set(name, cache = new WeakMap())
  const cached = cache.get(original)
  if (cached) return cached
  const wrapped: MenuRender = function RecordFieldMenu(props) {
    const source = useSource(name, options)
    return <>
      {createElement(original as ComponentType<MenuProps>, props)}
      {source && props.editor && !props.readOnly &&
        <RecordFieldSelect editor={props.editor} source={source} labels={options.labels} style={selectStyle} />}
    </>
  }
  cache.set(original, wrapped)
  return wrapped
}

function wrapComponent(component: ComponentConfig, options: EditorOptions): ComponentConfig {
  const bindings = component.collectionBindings
  if (!bindings) return component
  const fields = { ...component.fields }
  for (const [key, kind] of Object.entries(bindings)) {
    const field = fields[key]
    if (kind === 'media' && field?.type === 'custom') {
      fields[key] = { ...field, render: wrapMedia(field.render, options) }
    }
    if (kind === 'richText' && field?.type === 'richtext') {
      fields[key] = { ...field, renderMenu: wrapMenu(field.renderMenu as MenuRender | undefined, key, options) }
    }
  }
  let cache = blockRenders.get(bindings)
  if (!cache) blockRenders.set(bindings, cache = new WeakMap())
  let render = cache.get(component.render)
  if (!render) {
    const Render = component.render as ComponentType<Record<string, unknown>>
    render = function BoundComponent(props) {
      const sample = useContext(Sample)
      return createElement(Render, sample ? bindProps(props, bindings, sample) : props)
    }
    cache.set(component.render, render)
  }
  return { ...component, fields, render }
}

// Pages without lists can preview without contacting the collection endpoints.
function containsList(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  return ('type' in value && value.type === 'CollectionList') || Object.values(value).some(containsList)
}

export function setupCollections(config: Config, options: EditorOptions): PreviewConfig {
  const components = Object.fromEntries(Object.entries(config.components).map(([key, component]) =>
    [key, wrapComponent(component, options)]))
  return addPreviewLoader({ ...config, components }, {
    name: 'collection-data',
    // The editor's TipTap schema can flatten sanitized record markup such
    // as tables. Preview built-in Rich Text with its public renderer.
    renderConfig(composed) {
      const components = { ...composed.components }
      for (const [name, component] of Object.entries(config.components)) {
        if (component.render === RichTextEditorConfig.render) components[name] = RichTextConfig as ComponentConfig
      }
      return { ...composed, components }
    },
    loading: options.labels.loading,
    failure: options.labels.loadFailed,
    async load(data, composed, locale, signal) {
      if (!containsList(data)) return data
      const { limits, locale: listLocale } = await options.describe()
      signal.throwIfAborted()
      const plan = planCollectionData(data, composed, limits)
      const rows = await requestRows(options, plan.queries, 'visitor', signal, locale)
      return plan.expand(rows, { locale: listLocale })
    },
  })
}

type CanvasProps = {
  options: EditorOptions
  props: Record<string, unknown>
  children: ReactNode
}

interface CanvasBatch {
  listLocale?: string
  queries: CollectionQuery[]
  descriptions: Descriptions
  rows: CollectionRow[][]
}
type ParentSample = CanvasBatch & { indexFor: ReturnType<typeof planCollectionData>['indexFor'] }
const Outer = createContext<ParentSample | 'error' | 'deep' | null | undefined>(undefined)

export function useParentSource() {
  return usePuck((state) => {
    let item = state.selectedItem
    while (item && item.props.id !== 'root') {
      item = state.getParentById(item.props.id) ?? null
      if (item?.type === 'CollectionList') return String(item.props.source ?? '')
    }
    return undefined
  })
}

/** Fetch the editable template and its children together, even for random selections. */
export function ListCanvas({ props, children, options }: CanvasProps) {
  const locale = useContext(EditorLocale)
  const outer = useContext(Outer)
  const metadata = useMetadata(options, outer === undefined && String(props.source ?? ''))
  const query = listQuery(props, metadata?.limits)
  const { source } = query
  const { labels } = options
  const id = String(props.id)
  // Only changes to the descriptors should trigger a request while typing.
  const item = usePuck((state) => outer === undefined && source && state.getSelectorForId(id)
    ? state.getItemById(id) : undefined)
  const config = usePuck((state) => state.config)
  const plan = useMemo(() => {
    if (!item || !metadata) return
    const data: Data = { root: {}, content: [item] }
    return planCollectionData(data, config, metadata.limits)
  }, [item, config, metadata])
  const descriptors = plan ? JSON.stringify(plan.queries.length ? plan.queries : [query]) : ''
  const [batch, setBatch] = useState<CanvasBatch | 'error' | null>(null)
  useEffect(() => {
    setBatch(null)
    if (!descriptors || !metadata) return
    const queries = JSON.parse(descriptors) as CollectionQuery[]
    const controller = new AbortController()
    const { signal } = controller
    requestRows(options, queries, 'editor', signal, locale).then((rows) => {
      if (!signal.aborted) setBatch({ queries, rows, descriptions: metadata.sources, listLocale: metadata.locale })
    }, () => { if (!signal.aborted) setBatch('error') })
    return () => controller.abort()
  }, [options, descriptors, locale, metadata])

  if (outer === 'deep') return <p>{labels.nested}</p>
  const current = outer === undefined ? batch : outer
  let caption = !source ? labels.chooseSource : metadata === null || current === 'error' ? labels.loadFailed : labels.loading
  let sample: CollectionRow | undefined
  let preview: ReactNode = labels.itemText
  if (source && current && current !== 'error') {
    const { rows, queries, descriptions } = current
    const description = descriptions[source]
    const index = outer && outer !== 'error' ? outer.indexFor(props, 0) ?? -1 : 0
    const records = outer ? rows[index]?.filter((r) => r.parentId === rows[0]?.[0]?.id) ?? [] : rows[0]
    if (outer && description?.parentSource !== queries[0].source) caption = labels.nested
    else {
      sample = records[0]
      if (props.layout === 'inline' && typeof props.itemText === 'string' && props.itemText.trim()) {
        const format = inlineFormat({ ...props, listLocale: current.listLocale })
        const items = records.slice(0, 3).map((row) => inlineItem(props, row)?.text).filter((text): text is string => !!text)
        const gaps = inlineGaps(items, format)
        preview = items.length ? format.prefix + items.map((text, i) => gaps[i] + text).join('') + format.suffix
          : typeof props.emptyText === 'string' ? props.emptyText : ''
      }
      caption = (description?.label ?? source) + ' · ' +
        (records.length === 1 ? labels.oneRecord : labels.records.replace('{count}', String(records.length)))
    }
  }
  const parentSample = plan && batch && batch !== 'error' ? { ...batch, indexFor: plan.indexFor }
    : batch === 'error' || metadata === null ? 'error' : null
  return <div className={LIST_CANVAS_CLASS} style={{ outline: '1px dashed currentColor', outlineOffset: 2 }}>
    <div style={{ fontSize: 12, padding: '4px 8px' }}>{labels.list} · {caption}</div>
    {props.layout === 'inline' ? <span {...inlineStyle(props)}>{preview}</span> : <Outer.Provider value={outer === undefined ? parentSample : 'deep'}>
      <Sample.Provider value={sample ?? null}>
        <CollectionSample.Provider value={sample?.values ?? null}>{children}</CollectionSample.Provider>
      </Sample.Provider>
    </Outer.Provider>}
  </div>
}
