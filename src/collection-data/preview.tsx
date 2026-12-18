'use client'

/**
 * Filling placeholders in the editor's canvas.
 *
 * A Loop in the canvas shows its blocks once, editable, filled with the
 * first record it would show. The Loop provides that record through context;
 * `withLoopPreview` wraps each block's render so the strings it receives have
 * their placeholders filled. The block's saved props keep the placeholders: the
 * sidebar shows `{show.title}`, the canvas shows "Hamlet".
 *
 * Rich text is the exception. Puck hands a block its rich text as a live
 * inline editor, not as HTML, and filling that editor's value would save the
 * filled text. So while such a block is not selected, the canvas shows its
 * filled HTML instead of the editor; once it is selected, Puck's editor is
 * back, with the placeholders.
 */

import type { ComponentConfig, Config } from '@puckeditor/core'
import parse from 'html-react-parser'
import { createContext, createElement, Fragment, isValidElement, useContext, useMemo, type ReactElement, type ReactNode } from 'react'
import { sanitizeRichTextHtml } from '../sanitize/html.js'
import { fillPlaceholders } from './expand.js'

/** One Loop around a block: its token and the record it previews. */
export interface LoopPreviewFrame {
  token: string
  values: Record<string, string>
}

const LoopPreviewContext = createContext<readonly LoopPreviewFrame[]>([])

/** The id of the block selected in the editor, so its rich text stays editable. */
const SelectedBlockContext = createContext<unknown>(undefined)

/**
 * Makes `frame` the record the blocks inside preview, on top of any outer
 * Loop's. `selectedId` is the block selected in the editor, if any.
 */
export function LoopPreviewProvider({ frame, selectedId, children }: { frame: LoopPreviewFrame | null; selectedId?: unknown; children: ReactNode }) {
  const outer = useContext(LoopPreviewContext)
  const frames = useMemo(() => (frame ? [...outer, frame] : outer), [outer, frame])
  return (
    <LoopPreviewContext.Provider value={frames}>
      <SelectedBlockContext.Provider value={selectedId}>{children}</SelectedBlockContext.Provider>
    </LoopPreviewContext.Provider>
  )
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && !isValidElement(value)

/** `props` with every placeholder of the given Loops filled. Unchanged parts keep their identity. */
export function fillProps<T>(props: T, frames: readonly LoopPreviewFrame[]): T {
  if (!frames.length) return props
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') {
      let text = value
      // Innermost Loop first: its record is the one the block is about.
      for (let index = frames.length - 1; index >= 0; index -= 1) {
        text = fillPlaceholders(text, frames[index].token, frames[index].values)
      }
      return text
    }
    if (Array.isArray(value)) {
      const next = value.map(walk)
      return next.some((item, index) => item !== value[index]) ? next : value
    }
    if (isPlainObject(value)) {
      let changed = false
      const next: Record<string, unknown> = {}
      for (const [key, item] of Object.entries(value)) {
        // Puck's own context and block ids are never content.
        next[key] = key === 'puck' || key === 'id' ? item : walk(item)
        if (next[key] !== item) changed = true
      }
      return changed ? next : value
    }
    return value
  }
  return walk(props) as T
}

/** A block's props with the placeholders of the Loops around it filled. */
export function useLoopPreviewProps<T>(props: T): T {
  const frames = useContext(LoopPreviewContext)
  return useMemo(() => fillProps(props, frames), [props, frames])
}

/**
 * The HTML in a rich text prop as Puck's editor hands it over: its inline
 * editor carries it as `value`, its read-only view as `content`, each with the
 * richtext `field`. `undefined` for anything else.
 */
export function richTextHtml(value: unknown): string | undefined {
  if (!isValidElement(value)) return undefined
  const props = value.props as { value?: unknown; content?: unknown; field?: { type?: unknown }; children?: unknown }
  // Puck's client Render (the editor's Preview) wraps the read-only view in a Suspense.
  if (props.field === undefined && isValidElement(props.children)) return richTextHtml(props.children)
  if (props.field?.type !== 'richtext') return undefined
  const html = typeof props.value === 'string' ? props.value : props.content
  return typeof html === 'string' ? html : undefined
}

/** Rich text props with placeholders, shown filled and read-only. Other props as they are. */
export function fillRichText<T extends Record<string, unknown>>(props: T, frames: readonly LoopPreviewFrame[]): T {
  let next: Record<string, unknown> | undefined
  for (const [key, value] of Object.entries(props)) {
    const html = richTextHtml(value)
    if (html === undefined || !html.includes('{')) continue
    const filled = fillProps(html, frames)
    if (filled === html) continue
    next ??= { ...props }
    // The HTML's own elements, without a wrapper, as the RichText block renders stored HTML.
    next[key] = createElement(Fragment, null, parse(sanitizeRichTextHtml(filled))) as ReactElement
  }
  return (next ?? props) as T
}

/** A block inside a Loop: strings filled, and rich text filled while the block is not selected. */
function FilledInLoop({ render, props, frames }: { render: (props: Record<string, unknown>) => ReactNode; props: Record<string, unknown>; frames: readonly LoopPreviewFrame[] }) {
  const selected = useContext(SelectedBlockContext)
  const filled = useMemo(() => {
    const strings = fillProps(props, frames)
    return selected === props.id ? strings : fillRichText(strings, frames)
  }, [props, frames, selected])
  return createElement(render, filled)
}

type Render = ComponentConfig['render']

const wrapped = new WeakMap<Render, Render>()

function wrapRender(render: Render): Render {
  let result = wrapped.get(render)
  if (!result) {
    const Original = render as (props: Record<string, unknown>) => ReactNode
    const Filled = (props: Record<string, unknown>) => {
      const frames = useContext(LoopPreviewContext)
      // Outside a Loop nothing changes.
      if (!frames.length) return createElement(Original, props)
      return createElement(FilledInLoop, { render: Original, props, frames })
    }
    result = Filled as unknown as Render
    wrapped.set(render, result)
    wrapped.set(result, result)
  }
  return result
}

const configs = new WeakMap<Config, Config>()

/**
 * The editor config with placeholders filled in the canvas. Apply it to the
 * config you give `PuckConfigProvider`, once, at module scope. Blocks outside
 * a Loop render exactly as before.
 */
export function withLoopPreview<C extends Config>(config: C): C {
  const known = configs.get(config)
  if (known) return known as C
  const components = Object.fromEntries(
    Object.entries(config.components).map(([name, component]) => [name, { ...component, render: wrapRender(component.render) }]),
  )
  const result = { ...config, components } as C
  configs.set(config, result)
  configs.set(result, result)
  return result
}
