'use client'

/**
 * The Loop and Record Image blocks in the editor.
 *
 * In the canvas a Loop is one element: the blocks it holds, editable, filled
 * with the first record it would show (see `preview.tsx`), and a caption
 * saying how many records the page will show. Repeating the blocks there would
 * give each of them several drop targets. The page itself renders one copy per
 * record, see `Loop.server.tsx`.
 *
 * Text fields of blocks inside a Loop get an "Insert field" button, which puts
 * a placeholder such as `{show.title}` where the cursor is. Rich text fields
 * get it too; there it goes at the end of the last paragraph, as the editor's
 * cursor is out of reach.
 */

import { createUsePuck, type ComponentConfig, type Fields, type Plugin } from '@puckeditor/core'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PuckIntegration } from '../config/merge.js'
import { enclosingLoopSources } from './enclosing.js'
import type { LoopRow } from './expand.js'
import type { LoopSourceDescription } from './query.js'
import { mergeLoopLabels, type LoopLabelOverrides, type LoopLabels } from './labels.js'
import { LoopPreviewProvider, useLoopPreviewProps } from './preview.js'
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
  sourceToken,
  type LoopPlaceholder,
  type LoopSources,
} from './sources.js'

export interface LoopsPuckEditorOptions {
  /** The same definition passed to `loopsPlugin`. */
  sources: LoopSources
  /** Override any of the English words. */
  labels?: LoopLabelOverrides
  /** Payload's API route. Default `/api`. */
  apiPath?: string
}

type Slot = (props?: Record<string, unknown>) => ReactNode

const usePuck = createUsePuck()

const muted = { fontSize: 12, color: '#64748b', margin: 0 } as const

/* ------------------------------------------------------- source descriptions */

type Descriptions = Record<string, LoopSourceDescription>

const descriptionRequests = new Map<string, Promise<Descriptions>>()

/**
 * Each source's placeholders and sort fields, from the server: only the
 * Payload config knows which fields are dates. Asked once per editor.
 */
function loadDescriptions(apiPath: string): Promise<Descriptions> {
  let request = descriptionRequests.get(apiPath)
  if (!request) {
    request = fetch(`${apiPath}/puck-loops/fields`, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status))
        return ((await response.json()) as { sources: Descriptions }).sources
      })
      .catch((error: unknown) => {
        descriptionRequests.delete(apiPath)
        throw error
      })
    descriptionRequests.set(apiPath, request)
  }
  return request
}

function useDescriptions(apiPath: string): Descriptions | null {
  const [descriptions, setDescriptions] = useState<Descriptions | null>(null)
  useEffect(() => {
    let live = true
    loadDescriptions(apiPath).then((value) => live && setDescriptions(value), () => undefined)
    return () => {
      live = false
    }
  }, [apiPath])
  return descriptions
}

/* ------------------------------------------------------------- insert field */

type Group = { label: string; placeholders: LoopPlaceholder[] }

/** The fields the selected block may use: those of every Loop around it, innermost first. */
function useAvailableFields(sources: LoopSources, labels: LoopLabels, apiPath: string): Group[] {
  const id = usePuck((state) => state.selectedItem?.props.id as string | undefined)
  const data = usePuck((state) => state.appState.data)
  const descriptions = useDescriptions(apiPath)
  return useMemo(() => {
    const around = id ? enclosingLoopSources(data, id) : []
    return around
      .filter((slug) => Object.hasOwn(sources, slug))
      .reverse()
      .map((slug) => {
        const described = descriptions?.[slug]?.placeholders.map(({ key, label, variant }) => ({
          key,
          label: variant && variant !== 'url' ? `${label} – ${labels.variants[variant]}` : variant === 'url' ? labels.variants.url : label,
        }))
        // Until the server has answered: the fields as the definition lists them.
        return { label: sources[slug].label ?? slug, placeholders: described ?? sourcePlaceholders(slug, sources[slug]) }
      })
  }, [id, data, sources, descriptions, labels])
}

type FieldTypeProps = {
  children: ReactNode
  value: unknown
  onChange: (value: unknown) => void
  readOnly?: boolean
}

function InsertFieldButton({ groups, labels, onInsert }: { groups: Group[]; labels: LoopLabels; onInsert: (text: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div style={{ marginTop: 6 }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        style={{ fontSize: 12, padding: '2px 8px', border: '1px solid #cbd5e1', borderRadius: 4, background: '#fff', cursor: 'pointer' }}
      >
        {labels.insertField}
      </button>
      {open ? (
        <div style={{ marginTop: 6, padding: 6, border: '1px solid #e2e8f0', borderRadius: 4, background: '#fff' }}>
          {groups.map((group) => (
            <div key={group.label}>
              {groups.length > 1 ? <p style={{ ...muted, fontWeight: 600, margin: '4px 0' }}>{group.label}</p> : null}
              {group.placeholders.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    onInsert(`{${key}}`)
                    setOpen(false)
                  }}
                  style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 8, padding: '3px 6px', border: 0, background: 'transparent', cursor: 'pointer', fontSize: 12, textAlign: 'left' }}
                >
                  <span>{label}</span>
                  <code style={{ color: '#64748b' }}>{`{${key}}`}</code>
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** Puck's own text input, plus the button when the block sits inside a Loop. */
function makeFieldWithInsert(sources: LoopSources, labels: LoopLabels, apiPath: string) {
  return function FieldWithInsert({ children, value, onChange, readOnly }: FieldTypeProps) {
    const groups = useAvailableFields(sources, labels, apiPath)
    const box = useRef<HTMLDivElement>(null)
    if (!groups.length || readOnly) return <>{children}</>

    const insert = (text: string) => {
      const current = typeof value === 'string' ? value : ''
      const input = box.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
      // Where the cursor was; at the end when the field was never focused.
      const start = input?.selectionStart ?? current.length
      const end = input?.selectionEnd ?? current.length
      onChange(current.slice(0, start) + text + current.slice(end))
      requestAnimationFrame(() => {
        input?.focus()
        input?.setSelectionRange(start + text.length, start + text.length)
      })
    }

    return (
      <div ref={box}>
        {children}
        <InsertFieldButton groups={groups} labels={labels} onInsert={insert} />
      </div>
    )
  }
}

/** `html` with `text` at the end of its last paragraph, heading or list item. */
export function appendToRichText(html: string, text: string): string {
  const blocks = [...html.matchAll(/<\/(p|h[1-6]|li|blockquote)>/gi)]
  const last = blocks[blocks.length - 1]
  if (last?.index === undefined) return `${html}<p>${text}</p>`
  return html.slice(0, last.index) + text + html.slice(last.index)
}

/** Puck's own rich text editor, plus the button when the block sits inside a Loop. */
function makeRichTextWithInsert(sources: LoopSources, labels: LoopLabels, apiPath: string) {
  return function RichTextWithInsert({ children, value, onChange, readOnly }: FieldTypeProps) {
    const groups = useAvailableFields(sources, labels, apiPath)
    // Only HTML can take a placeholder; a field stored as JSON is left alone.
    if (!groups.length || readOnly || (value !== undefined && value !== null && typeof value !== 'string')) return <>{children}</>
    return (
      <div>
        {children}
        <InsertFieldButton groups={groups} labels={labels} onInsert={(text) => onChange(appendToRichText(typeof value === 'string' ? value : '', text))} />
      </div>
    )
  }
}

/* --------------------------------------------------------------- the canvas */

type Preview = { state: 'idle' | 'loading' | 'failed' } | { state: 'done'; count: number; sample: LoopRow | null }

/** How many records the page will show and the first of them, read with the editor's own access. */
function useLoopPreview(apiPath: string, source: string, preset: string, limit: number, order: string): Preview {
  const [preview, setPreview] = useState<Preview>({ state: 'idle' })
  useEffect(() => {
    if (!source) return setPreview({ state: 'idle' })
    const controller = new AbortController()
    setPreview({ state: 'loading' })
    const query = new URLSearchParams({ source, preset, limit: String(limit), order })
    fetch(`${apiPath}/puck-loops/rows?${query}`, { credentials: 'include', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status))
        const body = (await response.json()) as { count: number; sample: LoopRow | null }
        setPreview({ state: 'done', count: body.count, sample: body.sample })
      })
      .catch(() => {
        if (!controller.signal.aborted) setPreview({ state: 'failed' })
      })
    return () => controller.abort()
  }, [apiPath, source, preset, limit, order])
  return preview
}

function LoopCanvas({ props, sources, labels, apiPath }: { props: LoopProps; sources: LoopSources; labels: LoopLabels; apiPath: string }) {
  const Content = props.content as Slot
  const source = Object.hasOwn(sources, props.source) ? sources[props.source] : undefined
  // Random shows the first record; the page shuffles in the visitor's browser.
  const preview = useLoopPreview(apiPath, source ? props.source : '', props.preset, props.limit, props.order ?? 'default')
  const sample = preview.state === 'done' ? preview.sample : null
  const selectedId = usePuck((state) => state.selectedItem?.props.id)
  const frame = useMemo(
    () => (source && sample ? { token: sourceToken(props.source, source), values: sample.values } : null),
    [source, sample, props.source],
  )

  let status = labels.chooseSource
  if (source) {
    const parts = [source.label ?? props.source, labels.presets[props.preset as keyof LoopLabels['presets']] ?? props.preset]
    if (preview.state === 'loading') parts.push(labels.loading)
    if (preview.state === 'failed') parts.push(labels.loadFailed)
    if (preview.state === 'done') parts.push(labels.records.replace('{count}', String(preview.count)))
    status = parts.join(' · ')
  }

  return (
    <div className="puck-loop-editor" style={{ outline: '1px dashed #94a3b8', outlineOffset: 2 }}>
      <div style={{ fontSize: 11, lineHeight: '16px', padding: '2px 6px', color: '#475569', background: '#f1f5f9' }}>
        {labels.loop}: {status}
      </div>
      <LoopPreviewProvider frame={frame} selectedId={selectedId}>
        <Content />
      </LoopPreviewProvider>
    </div>
  )
}

/** The Record Image in the canvas, with its placeholders filled like every block's. */
function LoopImageCanvas(props: LoopImageProps & { puck?: { isEditing?: boolean } }) {
  const filled = useLoopPreviewProps(props)
  return renderLoopImage(filled, Boolean(props.puck?.isEditing))
}

/* ---------------------------------------------------------------- integration */

/** The editor side of Loops, for `PuckConfigProvider integrations`. Create it once, at module scope. */
export function loopsPuckEditor(options: LoopsPuckEditorOptions): PuckIntegration {
  const { sources, apiPath = '/api' } = options
  const labels = mergeLoopLabels(options.labels)
  const slugs = Object.keys(sources)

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
    order: {
      type: 'select',
      label: labels.order,
      options: [
        { label: labels.orderDefault, value: 'default' },
        { label: labels.orderRandom, value: 'random' },
      ],
    },
    emptyText: { type: 'text', label: labels.emptyText },
    content: { type: 'slot' },
    rows: { type: 'array', visible: false, arrayFields: { content: { type: 'slot' } } },
  } as unknown as Fields<LoopProps>

  const Loop: ComponentConfig<LoopProps> = {
    label: labels.loop,
    fields: baseFields,
    defaultProps: { ...loopDefaultProps, source: slugs[0] ?? '', limit: DEFAULT_LIMIT },
    resolveFields: async (data) => {
      const slug = data.props.source
      const source = Object.hasOwn(sources, slug) ? sources[slug] : undefined
      const presets = source ? sourcePresets(source) : ['all']
      const sortable = source ? ((await loadDescriptions(apiPath).catch(() => null))?.[slug]?.sortable ?? []) : []
      const orderOptions = [
        { label: labels.orderDefault, value: 'default' },
        { label: labels.orderRandom, value: 'random' },
        ...sortable.map(({ value, label }) => ({ label: labels.orderAsc.replace('{field}', label), value: `asc:${value}` })),
        ...sortable.map(({ value, label }) => ({ label: labels.orderDesc.replace('{field}', label), value: `desc:${value}` })),
      ]
      return {
        ...baseFields,
        order: { ...(baseFields.order as object), options: orderOptions },
        preset: { ...(baseFields.preset as object), options: presets.map((value) => ({ label: labels.presets[value as 'all'], value })) },
        limit: { ...(baseFields.limit as object), max: source ? sourceCap(source) : undefined },
      } as unknown as Fields<LoopProps>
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
    render: (props) => <LoopImageCanvas {...props} />,
  }

  const FieldWithInsert = makeFieldWithInsert(sources, labels, apiPath)
  const RichTextWithInsert = makeRichTextWithInsert(sources, labels, apiPath)
  const insertFieldPlugin: Plugin = {
    name: 'payload-puck-loops-insert-field',
    overrides: {
      fieldTypes: {
        text: FieldWithInsert as never,
        textarea: FieldWithInsert as never,
        richtext: RichTextWithInsert as never,
      },
    },
  }

  return {
    name: 'loops',
    components: { Loop, LoopImage },
    categories: { [LOOP_CATEGORY]: { title: labels.category, components: ['Loop', 'LoopImage'] } },
    plugins: [insertFieldPlugin],
  }
}
