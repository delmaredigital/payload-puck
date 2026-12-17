'use client'

/**
 * The Loop and Record Image blocks in the editor.
 *
 * In the canvas a Loop is one element: its Template, editable, with a caption
 * saying how many records the page will show. Repeating the Template there
 * would give every block in it several drop targets. The page itself renders
 * one copy per record, see `Loop.server.tsx`.
 */

import { createUsePuck, type ComponentConfig, type ComponentData, type Fields } from '@puckeditor/core'
import { useEffect, useState, type ReactNode } from 'react'
import type { PuckIntegration } from '../config/merge.js'
import type { LoopRow } from './expand.js'
import { mergeLoopLabels, type LoopLabelOverrides, type LoopLabels } from './labels.js'
import {
  LOOP_CATEGORY,
  LoopServerConfig,
  loopDefaultProps,
  loopImageDefaultProps,
  renderLoopImage,
  type LoopImageProps,
  type LoopProps,
} from './Loop.server.js'
import {
  DEFAULT_LIMIT,
  sourceCap,
  sourcePlaceholders,
  sourcePresets,
  type LoopSources,
} from './sources.js'

export interface LoopsPuckEditorOptions {
  /** The same definition passed to `loopsPlugin`. */
  sources: LoopSources
  /** Override any of the English words. */
  labels?: LoopLabelOverrides
  /** Payload's API route. Default `/api`. */
  apiPath?: string
  /** The block a Loop holds as its design. Default `Template`, the plugin's own. */
  templateComponent?: string
}

type Slot = (props?: Record<string, unknown>) => ReactNode

const usePuck = createUsePuck()

const newId = (type: string) =>
  `${type}-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`

/**
 * A Loop holds exactly one Template. Puck has no "one block" rule for a slot,
 * so this keeps it: an empty Loop gets a Template, and blocks or further
 * Templates that end up beside it are moved into the first one.
 */
export function withSingleTemplate(items: unknown, templateComponent: string): ComponentData[] {
  const list = (Array.isArray(items) ? items : []) as ComponentData[]
  const templates = list.filter((item) => item.type === templateComponent)
  if (list.length === 1 && templates.length === 1) return list
  const [first] = templates
  const moved = list.flatMap((item) => {
    if (item === first) return []
    if (item.type === templateComponent) return (item.props.content as ComponentData[] | undefined) ?? []
    return [item]
  })
  const base = first ?? { type: templateComponent, props: { id: newId(templateComponent), content: [] } }
  const content = [...(((base.props as Record<string, unknown>).content as ComponentData[] | undefined) ?? []), ...moved]
  return [{ ...base, props: { ...base.props, content } }]
}

function PlaceholderList({ placeholders, labels }: { placeholders: { key: string; label: string }[]; labels: LoopLabels }) {
  const [copied, setCopied] = useState('')
  if (!placeholders.length) return <p style={{ fontSize: 12, color: '#64748b', margin: 0 }}>{labels.noPlaceholders}</p>
  return (
    <div>
      <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 8px' }}>{labels.placeholdersHelp}</p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
        {placeholders.map(({ key, label }) => {
          const text = `{${key}}`
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(text).then(() => setCopied(key), () => undefined)
                }}
                style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 8, padding: '4px 8px', border: '1px solid #e2e8f0', borderRadius: 4, background: '#fff', cursor: 'pointer', fontSize: 12 }}
              >
                <code>{text}</code>
                <span style={{ color: '#64748b' }}>{copied === key ? labels.copied : label}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

type Count = { state: 'idle' | 'loading' | 'failed' } | { state: 'done'; rows: LoopRow[] }

/** How many records the page will show, read with the editor's own access. */
function useRecordCount(apiPath: string, source: string, preset: string, limit: number): Count {
  const [count, setCount] = useState<Count>({ state: 'idle' })
  useEffect(() => {
    if (!source) return setCount({ state: 'idle' })
    const controller = new AbortController()
    setCount({ state: 'loading' })
    const query = new URLSearchParams({ source, preset, limit: String(limit) })
    fetch(`${apiPath}/puck-loops/rows?${query}`, { credentials: 'include', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status))
        const body = (await response.json()) as { rows: LoopRow[] }
        setCount({ state: 'done', rows: body.rows })
      })
      .catch(() => {
        if (!controller.signal.aborted) setCount({ state: 'failed' })
      })
    return () => controller.abort()
  }, [apiPath, source, preset, limit])
  return count
}

function LoopCanvas({ props, sources, labels, apiPath }: { props: LoopProps & { template: unknown }; sources: LoopSources; labels: LoopLabels; apiPath: string }) {
  const Template = props.template as Slot
  const source = Object.hasOwn(sources, props.source) ? sources[props.source] : undefined
  const count = useRecordCount(apiPath, source ? props.source : '', props.preset, props.limit)

  let status = labels.chooseSource
  if (source) {
    const parts = [source.label ?? props.source, labels.presets[props.preset as keyof LoopLabels['presets']] ?? props.preset]
    if (count.state === 'loading') parts.push(labels.loading)
    if (count.state === 'failed') parts.push(labels.loadFailed)
    if (count.state === 'done') parts.push(labels.records.replace('{count}', String(count.rows.length)))
    status = parts.join(' · ')
  }

  return (
    <div className="puck-loop-editor" style={{ outline: '1px dashed #94a3b8', outlineOffset: 2 }}>
      <div style={{ fontSize: 11, lineHeight: '16px', padding: '2px 6px', color: '#475569', background: '#f1f5f9' }}>
        {labels.loop}: {status}
      </div>
      <Template />
    </div>
  )
}

/** The editor side of Loops, for `PuckConfigProvider integrations`. Create it once, at module scope. */
export function loopsPuckEditor(options: LoopsPuckEditorOptions): PuckIntegration {
  const { sources, apiPath = '/api', templateComponent = 'Template' } = options
  const labels = mergeLoopLabels(options.labels)
  const slugs = Object.keys(sources)

  // Reads the selected Loop's source itself: Puck keeps a custom field's first
  // render function, so one swapped in by resolveFields would never show.
  function SelectedPlaceholders() {
    const slug = usePuck((state) => state.selectedItem?.props.source)
    const source = typeof slug === 'string' && Object.hasOwn(sources, slug) ? sources[slug] : undefined
    return <PlaceholderList labels={labels} placeholders={source ? sourcePlaceholders(slug as string, source) : []} />
  }

  const baseFields = {
    source: {
      type: 'select',
      label: labels.source,
      options: [
        { label: labels.chooseSource, value: '' },
        ...slugs.map((slug) => ({ label: sources[slug].label ?? slug, value: slug })),
      ],
    },
    preset: {
      type: 'select',
      label: labels.preset,
      options: (['all', 'upcoming', 'past'] as const).map((value) => ({ label: labels.presets[value], value })),
    },
    limit: { type: 'number', label: labels.limit, min: 1 },
    emptyText: { type: 'text', label: labels.emptyText },
    placeholders: { type: 'custom', label: labels.placeholders, render: SelectedPlaceholders },
    template: { type: 'slot', allow: [templateComponent] },
    rows: { type: 'array', visible: false, arrayFields: { content: { type: 'slot' } } },
  } as unknown as Fields<LoopProps>

  const Loop: ComponentConfig<LoopProps> = {
    label: labels.loop,
    fields: baseFields,
    defaultProps: { ...loopDefaultProps, source: slugs[0] ?? '', limit: DEFAULT_LIMIT },
    resolveFields: (data) => {
      const slug = data.props.source
      const source = Object.hasOwn(sources, slug) ? sources[slug] : undefined
      const presets = source ? sourcePresets(source) : ['all']
      return {
        ...baseFields,
        preset: { ...(baseFields.preset as object), options: presets.map((value) => ({ label: labels.presets[value as 'all'], value })) },
        limit: { ...(baseFields.limit as object), max: source ? sourceCap(source) : undefined },
      } as unknown as Fields<LoopProps>
    },
    resolveData: (data) => {
      const template = withSingleTemplate(data.props.template, templateComponent)
      return template === data.props.template ? data : { ...data, props: { ...data.props, template } }
    },
    render: (props) => {
      if (!props.puck?.isEditing) return LoopServerConfig.render(props as never)
      return <LoopCanvas props={props as never} sources={sources} labels={labels} apiPath={apiPath} />
    },
  }

  const LoopImage: ComponentConfig<LoopImageProps> = {
    label: labels.loopImage,
    fields: {
      src: { type: 'text', label: labels.imageSrc },
      alt: { type: 'text', label: labels.imageAlt },
      aspectRatio: {
        type: 'select',
        label: labels.aspectRatio,
        options: ['auto', '1/1', '4/3', '3/2', '16/9'].map((value) => ({ label: value, value })),
      },
      fit: {
        type: 'radio',
        label: labels.fit,
        options: [
          { label: labels.fitCover, value: 'cover' },
          { label: labels.fitContain, value: 'contain' },
        ],
      },
    },
    defaultProps: loopImageDefaultProps,
    render: (props) => renderLoopImage(props, Boolean(props.puck?.isEditing)),
  }

  return {
    name: 'loops',
    components: { Loop, LoopImage },
    categories: { [LOOP_CATEGORY]: { title: labels.category, components: ['Loop', 'LoopImage'] } },
  }
}
