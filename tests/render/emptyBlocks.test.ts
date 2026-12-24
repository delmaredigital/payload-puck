/**
 * A block without its picture or items is unfinished work in the editor. The
 * editor says so; visitors, and Preview, get nothing in its place.
 */

import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ComponentConfig, Config, Data } from '@puckeditor/core'
import { describe, expect, it } from 'vitest'
import { baseConfig } from '../../src/config/index.js'
import { editorConfig } from '../../src/config/config.editor.js'
import { emailBaseConfig } from '../../src/config/config.email.js'
import { emailEditorConfig } from '../../src/config/config.email.editor.js'
import { renderToEmailHtml } from '../../src/email/renderToEmailHtml.js'
import { PageRenderer } from '../../src/render/PageRenderer.js'

const HINTS = /No image|No accordion items/

const cases = [
  ['Image', { image: null }],
  ['Image', { image: { id: '', url: '' } }],
  ['Card', { image: null, heading: 'Garden room', text: 'Own terrace' }],
  ['Card', { image: { id: '', url: '', alt: '' }, heading: 'Garden room', text: 'Own terrace' }],
  ['Accordion', { items: [] }],
] as const

function page(config: Config, type: string, props: object): Data {
  return { root: { props: {} }, content: [{ type, props: { ...config.components[type].defaultProps, ...props, id: 'x' } }] } as Data
}

/** The block as Puck draws it on the editor's canvas */
function canvas(config: Config, type: string, props: object) {
  const { render, defaultProps } = config.components[type] as ComponentConfig
  return renderToStaticMarkup(createElement(render as unknown as ComponentType<any>, { ...defaultProps, ...props, id: 'x', puck: { isEditing: true } }))
}

describe('an unfinished block', () => {
  it.each(cases)('%s %j shows no hint to visitors or in Preview', (type, props) => {
    for (const config of [baseConfig, editorConfig] as unknown as Config[]) {
      const html = renderToStaticMarkup(createElement(PageRenderer, { config, data: page(config, type, props) }))
      expect(html).not.toMatch(HINTS)
      if (type === 'Card') {
        expect(html).toContain('Garden room')
        // No empty box where the picture would be
        expect(html).not.toContain('aspect-video')
      } else {
        expect(html).not.toMatch(/bg-(muted|card)/)
      }
    }
  })

  it.each(cases)('%s %j keeps its hint on the canvas', (type, props) => {
    expect(canvas(editorConfig as unknown as Config, type, props)).toMatch(HINTS)
  })

  it('stays out of a sent email, and keeps its hint in the email editor', () => {
    for (const config of [emailBaseConfig, emailEditorConfig] as unknown as Config[]) {
      expect(renderToEmailHtml(page(config, 'EmailImage', { image: null }), { config })).not.toMatch(HINTS)
    }
    expect(canvas(emailEditorConfig as unknown as Config, 'EmailImage', { image: null })).toMatch(HINTS)
  })
})
