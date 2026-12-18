// @vitest-environment happy-dom
/**
 * The canvas shows a Loop's blocks filled with its first record, while the
 * saved props keep their placeholders.
 */

import { createElement, Suspense, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { fillProps, fillRichText, LoopPreviewProvider, richTextHtml, withLoopPreview } from '../../src/loops/preview.js'

const show = { token: 'show', values: { 'show.title': 'Hamlet', 'show.url': '/shows/hamlet' } }
const course = { token: 'course', values: { 'course.title': 'Basics' } }

describe('fillProps', () => {
  it('fills strings at any depth and leaves the puck context and ids alone', () => {
    const puck = { isEditing: true }
    const props = { id: '{show.title}', text: '{show.title}', link: { href: '{show.url}' }, list: ['{show.title}'], puck }
    const filled = fillProps(props, [show])
    expect(filled).toEqual({ id: '{show.title}', text: 'Hamlet', link: { href: '/shows/hamlet' }, list: ['Hamlet'], puck })
    expect(filled.puck).toBe(puck)
    expect(props.text).toBe('{show.title}')
  })

  it('returns the same object when nothing changes, and outside a Loop', () => {
    const props = { text: 'Plain' }
    expect(fillProps(props, [show])).toBe(props)
    expect(fillProps({ text: '{show.title}' }, []).text).toBe('{show.title}')
  })

  it('fills an outer Loop’s placeholders inside an inner Loop', () => {
    expect(fillProps({ text: '{course.title}: {show.title}' }, [course, show]).text).toBe('Basics: Hamlet')
  })
})

describe('withLoopPreview', () => {
  const config = withLoopPreview({
    components: { Heading: { render: ({ text }: { text: string }) => createElement('h3', null, text) } },
  } as never) as unknown as { components: { Heading: { render: (props: unknown) => ReactNode } } }

  const heading = (frame: typeof show | null) =>
    renderToStaticMarkup(
      createElement(LoopPreviewProvider, { frame, children: createElement(config.components.Heading.render as never, { text: '{show.title}' }) }),
    )

  it('renders a block inside a Loop with the record’s values', () => {
    expect(heading(show)).toBe('<h3>Hamlet</h3>')
  })

  it('renders the placeholder while no record has arrived', () => {
    expect(heading(null)).toBe('<h3>{show.title}</h3>')
  })

  it('wraps a config once', () => {
    const base = { components: {} } as never
    expect(withLoopPreview(base)).toBe(withLoopPreview(base))
    expect(withLoopPreview(withLoopPreview(base))).toBe(withLoopPreview(base))
  })
})

describe('rich text in the canvas', () => {
  const field = { type: 'richtext' }
  const html = '<p>At <strong>{show.title}</strong></p>'

  it('reads the HTML from Puck’s inline editor and from its read-only view', () => {
    expect(richTextHtml(createElement('div', { value: html, field }))).toBe(html)
    expect(richTextHtml(createElement('div', { content: html, field }))).toBe(html)
    expect(richTextHtml(createElement('div', { value: html, field: { type: 'text' } }))).toBeUndefined()
    expect(richTextHtml(html)).toBeUndefined()
  })

  it('reads the HTML inside the Suspense Puck’s client Render (the Preview) puts around it', () => {
    const view = createElement(Suspense, { fallback: null, children: createElement('div', { content: html, field }) })
    expect(richTextHtml(view)).toBe(html)
  })

  it('shows rich text with placeholders filled, sanitized and read-only', () => {
    const editor = createElement('div', { value: '<p onclick="x()">{show.title} &amp; co</p>', field })
    const props = fillRichText({ id: 'r', content: editor, other: 'kept' }, [{ token: 'show', values: { 'show.title': '<b>Tom</b>' } }])
    expect(props.other).toBe('kept')
    expect(renderToStaticMarkup(props.content as never)).toBe('<p>&lt;b&gt;Tom&lt;/b&gt; &amp; co</p>')
  })

  it('leaves rich text without placeholders as Puck’s editor', () => {
    const editor = createElement('div', { value: '<p>Plain</p>', field })
    const props = { content: editor }
    expect(fillRichText(props, [show])).toBe(props)
  })
})

describe('rich text of a block inside a Loop', () => {
  const field = { type: 'richtext' }
  const config = withLoopPreview({
    components: { RichText: { render: ({ content }: { content: ReactNode }) => createElement('section', null, content) } },
  } as never) as unknown as { components: { RichText: { render: (props: unknown) => ReactNode } } }
  const block = (selectedId?: string) =>
    renderToStaticMarkup(
      createElement(LoopPreviewProvider, {
        frame: show,
        selectedId,
        children: createElement(config.components.RichText.render as never, {
          id: 'rich',
          content: createElement('span', { 'data-editor': true, value: '<p>{show.title}</p>', field }),
        }),
      }),
    )

  it('is filled while the block is not selected', () => {
    expect(block()).toBe('<section><p>Hamlet</p></section>')
  })

  it('is Puck’s editor, placeholders and all, once the block is selected', () => {
    expect(block('rich')).toContain('data-editor')
  })
})
