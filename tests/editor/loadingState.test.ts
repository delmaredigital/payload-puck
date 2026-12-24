import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { LoadingState } from '../../src/editor/components/LoadingState.js'

// Payload's admin has no Tailwind: a utility class there does nothing
it('brings the styles for every class it uses', () => {
  const markup = renderToStaticMarkup(createElement(LoadingState))
  const [, css] = markup.match(/<style[^>]*>([^<]*)<\/style>/) ?? []
  const classes = [...markup.matchAll(/class="([^"]*)"/g)].flatMap(([, names]) => names.split(' '))
  expect(classes.length).toBeGreaterThan(0)
  for (const name of new Set(classes)) expect(css).toContain(`.${name}`)
})

it('names what is loading for a screen reader, and shows a message only when given one', () => {
  expect(renderToStaticMarkup(createElement(LoadingState))).toMatch(/role="status"[^>]*aria-label="Loading editor"/)
  expect(renderToStaticMarkup(createElement(LoadingState))).not.toContain('Loading editor<')
  expect(renderToStaticMarkup(createElement(LoadingState, { message: 'Almost there' }))).toContain('Almost there')
})
