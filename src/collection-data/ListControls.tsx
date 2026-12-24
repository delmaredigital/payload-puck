'use client'

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { DEFAULT_BUTTON_VARIANTS, DEFAULT_FOCUS_RING } from '../theme/defaults.js'
import { LIST_ITEM_CLASS } from '../components/layout/cardWidth.js'
import { inlineGaps, type InlineFormat } from './inline.js'
import { shuffled } from './ordering.js'

interface Controls {
  inline?: InlineFormat
  /** Inline only: each record's text, for joining in the site's language. */
  labels?: string[]
  items: ReactNode[]
  initial: number
  step: number
  label: string
  variant: string
  below: boolean
  shuffle: boolean
}

/** Receive rendered slots, never the Puck render functions, across the RSC boundary. */
export function ListControls({ inline, labels = [], items, initial, step, label, variant, below, shuffle }: Controls) {
  const [visible, setVisible] = useState(initial)
  const [order, setOrder] = useState<number[]>()
  const next = useRef<HTMLElement | null>(null)
  const [firstNew, setFirstNew] = useState<number>()
  const total = items.length
  useEffect(() => {
    if (shuffle) setOrder(shuffled(Array.from({ length: total }, (_, i) => i)))
  }, [shuffle, total])
  useEffect(() => {
    // Keep keyboard navigation at the start of the new batch, including the final click.
    const first = next.current?.querySelector<HTMLElement>(':scope > :not(style, script, template, .puck-gap-js, .puck-gap-nojs)')
    if (first) {
      if (first.tabIndex < 0 && !first.hasAttribute('tabindex')) first.tabIndex = -1
      first.focus({ preventScroll: true })
    }
  }, [firstNew])
  const style = Object.hasOwn(DEFAULT_BUTTON_VARIANTS, variant) ? variant : 'default'
  const Wrapper = inline ? 'span' : 'div'
  // Join only what is visible, in the order shown, so "and" sits before the last record shown.
  const shown = items.map((_, i) => shuffle && order?.length === total ? order[i] : i)
  const gaps = inline ? inlineGaps(shown.slice(0, visible).map((index) => labels[index] ?? ''), inline) : []
  // Without JavaScript every record shows, in server order: join them all.
  const full = inline && initial < total ? inlineGaps(shown.map((index) => labels[index] ?? ''), inline) : []
  const gap = (i: number): ReactNode => {
    if (!inline || i === 0 && !gaps[0] && !full[0]) return null
    if (i >= visible) return full[i] ?? inline.separator
    if (initial === total || gaps[i] === full[i]) return gaps[i]
    return <><span className="puck-gap-js">{gaps[i]}</span><span className="puck-gap-nojs" style={{ display: 'none' }}>{full[i]}</span></>
  }
  const records = <>
    {inline?.prefix}
    {initial < total && <noscript><style>{'.puck-more-hidden{display:contents!important}.puck-more-button{display:none!important}.puck-gap-js{display:none!important}.puck-gap-nojs{display:inline!important}'}</style></noscript>}
    {items.map((_, i) => {
      const index = shown[i]
      const item = <>{gap(i)}{items[index]}</>
      if (initial === total) return <Fragment key={index}>{item}</Fragment>
      // Keep all records in the HTML and preserve mounted components on reveal.
      return <Wrapper key={index} className={i >= visible ? `${LIST_ITEM_CLASS} puck-more-hidden` : LIST_ITEM_CLASS}
        ref={i === firstNew ? (node) => { next.current = node } : undefined} style={{ display: i >= visible ? 'none' : 'contents' }}>
        {item}
      </Wrapper>
    })}
    {inline?.suffix}
    {visible < total && <Wrapper className="puck-more-button" style={{
      display: 'flex', justifyContent: 'center', alignItems: 'center',
      ...(below && !inline ? { gridColumn: '1 / -1', flexBasis: '100%' } : {}),
    }}>
      <button type="button" style={{ minHeight: 44, paddingInline: 16, cursor: 'pointer' }}
        className={`inline-flex h-10 items-center justify-center rounded-md px-4 font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 ${DEFAULT_FOCUS_RING} ${DEFAULT_BUTTON_VARIANTS[style]?.classes ?? ''}`}
        onClick={() => {
          setFirstNew(visible)
          setVisible(Math.min(visible + step, total))
        }}>
        {label}
      </button>
    </Wrapper>}
  </>
  return inline ? <span>{records}</span> : records
}
