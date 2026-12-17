/**
 * The Loop and Record Image blocks as the page renders them. Server-safe.
 *
 * A Loop holds one Template block: the design of a single record. On the page
 * it renders no element of its own. Each record's copy of the Template goes
 * straight into whatever layout the Loop sits in, so in a Grid every record is
 * a grid cell and in a Flex row every record is a flex item.
 *
 * The copies come from `resolveLoops`, which the page route runs first.
 */

import type { ComponentConfig } from '@puckeditor/core'
import type { ReactNode } from 'react'
import { isUnsafeUrl } from './expand.js'
import { warnOnce } from '../config/merge.js'
import type { PuckIntegration } from '../config/merge.js'

export interface LoopProps {
  /** The collection slug. */
  source: string
  preset: string
  limit: number
  /** Shown in place of the records when there are none. Empty shows nothing. */
  emptyText: string
  /** One Template block, the design of a single record. */
  template: unknown
  /** Set by `resolveLoops`: one filled copy of the template per record. */
  rows?: { content: unknown }[]
}

export const loopDefaultProps: LoopProps = {
  source: '',
  preset: 'all',
  limit: 6,
  emptyText: '',
  template: [],
}

/** A slot rendered without an element of its own, so its blocks join the parent layout. */
const Bare = ({ children }: { children?: ReactNode }) => <>{children}</>

type SlotComponent = (props: { as?: unknown }) => ReactNode

export const LoopServerConfig: ComponentConfig<LoopProps> = {
  label: 'Loop',
  fields: {
    template: { type: 'slot' },
    rows: { type: 'array', visible: false, arrayFields: { content: { type: 'slot' } } },
  } as never,
  defaultProps: loopDefaultProps,
  render: ({ rows, emptyText }) => {
    if (!Array.isArray(rows)) {
      warnOnce('[payload-puck] loops: a Loop rendered without rows. Run resolveLoops() on the page data before rendering it.')
      return <></>
    }
    if (!rows.length) return emptyText ? <p className="puck-loop-empty">{emptyText}</p> : <></>
    return (
      <>
        {rows.map((row, index) => {
          const Row = row.content as SlotComponent
          return <Row key={index} as={Bare} />
        })}
      </>
    )
  },
}

export interface LoopImageProps {
  /** A placeholder such as `{show.image}`, or any image URL. */
  src: string
  alt: string
  aspectRatio: string
  fit: 'cover' | 'contain'
}

export const loopImageDefaultProps: LoopImageProps = {
  src: '',
  alt: '',
  aspectRatio: '16/9',
  fit: 'cover',
}

/** An image from a URL, so a Loop can fill it from a record. */
export function renderLoopImage({ src, alt, aspectRatio, fit }: LoopImageProps, editing = false) {
  const url = typeof src === 'string' ? src.trim() : ''
  const ratio = aspectRatio && aspectRatio !== 'auto' ? aspectRatio : undefined
  // Unfilled placeholders and unsafe URLs draw nothing on the page.
  if (!url || url.includes('{') || isUnsafeUrl(url)) {
    if (!editing) return <></>
    return (
      <div className="puck-loop-image puck-loop-image--empty" style={{ aspectRatio: ratio ?? '16/9', display: 'grid', placeItems: 'center', background: '#f1f5f9', color: '#64748b', fontSize: 13 }}>
        {url || 'Image'}
      </div>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="puck-loop-image" src={url} alt={alt ?? ''} loading="lazy" style={{ display: 'block', width: '100%', height: ratio ? 'auto' : undefined, aspectRatio: ratio, objectFit: fit }} />
  )
}

export const LoopImageServerConfig: ComponentConfig<LoopImageProps> = {
  label: 'Record Image',
  defaultProps: loopImageDefaultProps,
  render: (props) => renderLoopImage(props),
}

export const LOOP_CATEGORY = 'loops'

/**
 * The render side of Loops, for `extendConfig({ integrations })`. The page
 * route must also run `resolveLoops` on the page data.
 */
export function loopsPuck(): PuckIntegration {
  return {
    name: 'loops',
    components: { Loop: LoopServerConfig, LoopImage: LoopImageServerConfig },
    categories: { [LOOP_CATEGORY]: { title: 'Collections', components: ['Loop', 'LoopImage'] } },
  }
}
