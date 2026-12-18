/**
 * The Loop and Record Image blocks as the page renders them. Server-safe.
 *
 * A Loop holds the blocks that show one record. On the page it renders no
 * element of its own: each record's copy of those blocks goes straight into
 * whatever layout the Loop sits in. Put a single Flex or Container inside the
 * Loop, and in a Grid every record is one grid cell.
 *
 * The copies come from `resolveLoops`, which the page route runs first.
 */

import type { ComponentConfig } from '@puckeditor/core'
import { Fragment, type ReactNode } from 'react'
import { isUnsafeUrl } from './expand.js'
import { LoopList } from './LoopList.js'
import { DEFAULT_LIMIT, moreMode, type LoopMoreMode } from './sources.js'
import { cn } from '../fields/shared.js'
import { DEFAULT_BUTTON_VARIANTS, DEFAULT_FOCUS_RING } from '../theme/defaults.js'
import { getVariantClasses } from '../theme/utils.js'
import { warnOnce } from '../config/merge.js'
import type { PuckIntegration } from '../config/merge.js'

export interface LoopProps {
  /** The collection slug. */
  source: string
  preset: string
  limit: number
  /** `default`, `random`, or `asc:<field>` / `desc:<field>`. Sorting happens on the server, before the cap. */
  order: string
  /** Shown in place of the records when there are none. Empty shows nothing. */
  emptyText: string
  /**
   * Load every record up to the source's cap and show `limit` of them, with a
   * button that shows `limit` more per click: `text` the button alone after
   * the records, `card` in a cell as large as a record's. Default `no`.
   */
  showMore?: LoopMoreMode
  /** The button's text. Default `Show more`. */
  moreText?: string
  /** The button's look: a variant of the Button block (`default`, `outline`, `link`, ...). */
  moreVariant?: string
  /** The blocks that show one record. */
  content: unknown
  /** Set by `resolveLoops`: one filled copy of `content` per record. */
  rows?: { content: unknown }[]
}

export const loopDefaultProps: LoopProps = {
  source: '',
  preset: 'all',
  limit: 6,
  order: 'default',
  emptyText: '',
  showMore: 'no',
  moreText: 'Show more',
  moreVariant: 'default',
  content: [],
}

/**
 * The "Show more" button's classes: those of a Button block of the same
 * variant at its default size, so it looks like the site's buttons, plus
 * `puck-loop-more` for a site's own styles.
 */
export function moreButtonClasses(variant: unknown): string {
  return cn(
    'puck-loop-more',
    'inline-flex items-center justify-center font-medium transition-colors cursor-pointer',
    `focus:outline-none focus:ring-2 focus:ring-offset-2 ${DEFAULT_FOCUS_RING}`,
    getVariantClasses(DEFAULT_BUTTON_VARIANTS, typeof variant === 'string' ? variant : 'default', 'default'),
    'h-10 px-4 rounded-md',
  )
}

/** How many records a Loop shows at first: its `limit`, as a whole number of at least 1. */
export function firstStep(limit: unknown): number {
  const value = Math.floor(Number(limit))
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_LIMIT
}

/** A slot rendered without an element of its own, so its blocks join the parent layout. */
const Bare = ({ children }: { children?: ReactNode }) => <>{children}</>

type SlotComponent = (props: { as?: unknown }) => ReactNode

export const LoopServerConfig: ComponentConfig<LoopProps> = {
  label: 'Loop',
  fields: {
    content: { type: 'slot' },
    rows: { type: 'array', visible: false, arrayFields: { content: { type: 'slot' } } },
  } as never,
  defaultProps: loopDefaultProps,
  render: ({ rows, emptyText, order, limit, showMore, moreText, moreVariant }) => {
    if (!Array.isArray(rows)) {
      warnOnce('[payload-puck] loops: a Loop rendered without rows. Run resolveLoops() on the page data before rendering it.')
      return <></>
    }
    if (!rows.length) return emptyText ? <p className="puck-loop-empty">{emptyText}</p> : <></>
    const copies = rows.map((row, index) => {
      const Row = row.content as SlotComponent
      return (
        <Fragment key={index}>
          <Row as={Bare} />
        </Fragment>
      )
    })
    // Random: the server writes the natural order, the browser shuffles it.
    const random = order === 'random'
    // Show more: all records up to the cap are here, the browser shows `limit` at a time.
    const more = moreMode(showMore)
    const step = more !== 'no' && rows.length > firstStep(limit) ? firstStep(limit) : 0
    if (!random && !step) return <>{copies}</>
    return (
      <LoopList random={random} step={step} more={more === 'text' ? 'text' : 'card'} buttonClassName={moreButtonClasses(moreVariant)} moreText={(typeof moreText === 'string' && moreText.trim()) || 'Show more'}>
        {copies}
      </LoopList>
    )
  },
}

/*
 * Record Image: a TEMPORARY WORKAROUND.
 *
 * The core Image block already renders a record's picture when its `image`
 * holds placeholders ({ url: '{show.image}', alt: '{show.image.alt}' }): the
 * Loop fills strings at any depth. Two things in payload-puck itself stand in
 * the way, and are meant for a separate pull request:
 *  - MediaField (a custom field) offers no way to put a placeholder in, and its
 *    URL tab rejects `{show.image}` as an invalid URL;
 *  - the Image block draws "No image selected" on the live page when a record
 *    has no picture.
 * Once that is merged, Loops use the core Image and this block goes away.
 */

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
