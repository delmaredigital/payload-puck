import { describe, expect, it } from 'vitest'
import { expandTemplate, fillPlaceholders } from '../../src/loops/expand.js'
import { withSingleTemplate } from '../../src/loops/Loop.editor.js'
import { mergeLoopLabels } from '../../src/loops/labels.js'
import { loopsPlugin } from '../../src/loops/plugin.js'
import { clampLimit, sourcePlaceholders } from '../../src/loops/sources.js'

const values = { 'show.title': 'Tom & <Jerry>', 'show.url': 'javascript:alert(1)', 'show.empty': '' }

describe('fillPlaceholders', () => {
  it('fills plain text as is and escapes inside markup', () => {
    expect(fillPlaceholders('{show.title}!', 'show', values)).toBe('Tom & <Jerry>!')
    expect(fillPlaceholders('<p>{show.title}</p>', 'show', values)).toBe('<p>Tom &amp; &lt;Jerry&gt;</p>')
  })

  it('leaves other tokens alone and empties unknown fields', () => {
    expect(fillPlaceholders('{course.title} {show.nope}', 'show', values)).toBe('{course.title} ')
  })

  it('never lets a record value turn a link into script', () => {
    expect(fillPlaceholders('{show.url}', 'show', values)).toBe('')
    expect(fillPlaceholders(' java\nscript:{show.empty}x', 'show', values)).toBe('')
  })
})

describe('expandTemplate', () => {
  it('fills nested blocks and suffixes every id', () => {
    const template = [{ type: 'Template', props: { id: 't', content: [{ type: 'Heading', props: { id: 'h', text: '{show.title}' } }] } }]
    const [copy] = expandTemplate(template, 'show', { id: '7', values })
    expect(copy.props.id).toBe('t:7')
    expect(copy.props.content[0].props).toEqual({ id: 'h:7', text: 'Tom & <Jerry>' })
    expect(template[0].props.content[0].props.text).toBe('{show.title}')
  })
})

describe('withSingleTemplate', () => {
  const heading = { type: 'Heading', props: { id: 'h' } }
  it('gives an empty Loop a Template', () => {
    const [item] = withSingleTemplate([], 'Template')
    expect(item.type).toBe('Template')
    expect(item.props.content).toEqual([])
  })
  it('keeps a single Template as it is', () => {
    const list = [{ type: 'Template', props: { id: 't', content: [heading] } }]
    expect(withSingleTemplate(list, 'Template')).toBe(list)
  })
  it('moves stray blocks and further Templates into the first Template', () => {
    const other = { type: 'Text', props: { id: 'x' } }
    const list = [heading, { type: 'Template', props: { id: 't', content: [] } }, { type: 'Template', props: { id: 'u', content: [other] } }]
    const result = withSingleTemplate(list, 'Template')
    expect(result).toHaveLength(1)
    expect(result[0].props.id).toBe('t')
    expect(result[0].props.content).toEqual([heading, other])
  })
})

describe('sources', () => {
  it('caps the limit at the source maximum and at 100', () => {
    expect(clampLimit(50, { fields: { title: true }, maxRecords: 10 })).toBe(10)
    expect(clampLimit(500, { fields: { title: true }, maxRecords: 500 })).toBe(100)
    expect(clampLimit('nonsense', { fields: { title: true } })).toBe(6)
  })

  it('lists placeholders with the link last', () => {
    expect(sourcePlaceholders('shows', { token: 'show', fields: { title: { label: 'Title' } }, link: { field: 'slug' } })).toEqual([
      { key: 'show.title', label: 'Title' },
      { key: 'show.url', label: 'URL' },
    ])
  })

  it('rejects clashing tokens and empty field lists', () => {
    expect(() => loopsPlugin({ sources: { a: { token: 'x', fields: { t: true } }, b: { token: 'x', fields: { t: true } } } })).toThrow(/both use the token "x"/)
    expect(() => loopsPlugin({ sources: { a: { fields: {} } } })).toThrow(/lists no fields/)
  })

  it('keeps English labels unless overridden', () => {
    const labels = mergeLoopLabels({ loop: 'Wiederholung', presets: { upcoming: 'Kommende' } })
    expect(labels.loop).toBe('Wiederholung')
    expect(labels.presets).toEqual({ all: 'All', upcoming: 'Kommende', past: 'Past' })
  })
})
