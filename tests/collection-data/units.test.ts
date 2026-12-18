import { describe, expect, it } from 'vitest'
import { expandTemplate, fillPlaceholders } from '../../src/loops/expand.js'
import { enclosingLoopSources } from '../../src/loops/enclosing.js'
import { appendToRichText } from '../../src/loops/Loop.editor.js'
import { shuffled } from '../../src/loops/LoopList.js'
import { mergeLoopLabels, orderOptions, presetLabel } from '../../src/loops/labels.js'
import { loopsPlugin } from '../../src/loops/plugin.js'
import { clampLimit, moreMode, sourcePlaceholders, sourcePresets } from '../../src/loops/sources.js'

const values = { 'show.title': 'Tom & <Jerry>', 'show.url': 'javascript:alert(1)', 'show.empty': '' }

describe('fillPlaceholders', () => {
  it('fills plain text as is and escapes inside markup', () => {
    expect(fillPlaceholders('{show.title}!', 'show', values)).toBe('Tom & <Jerry>!')
    expect(fillPlaceholders('<p>{show.title}</p>', 'show', values)).toBe('<p>Tom &amp; &lt;Jerry&gt;</p>')
  })

  it('escapes in markup that does not start with a tag', () => {
    expect(fillPlaceholders('Hello <b>{show.title}</b>', 'show', values)).toBe('Hello <b>Tom &amp; &lt;Jerry&gt;</b>')
    expect(fillPlaceholders('{show.title}<br>', 'show', values)).toBe('Tom &amp; &lt;Jerry&gt;<br>')
  })

  it('leaves other tokens alone and empties unknown fields', () => {
    expect(fillPlaceholders('{course.title} {show.nope}', 'show', values)).toBe('{course.title} ')
  })

  it('never lets a record value turn a link into script', () => {
    expect(fillPlaceholders('{show.url}', 'show', values)).toBe('')
    expect(fillPlaceholders(' java\nscript:{show.empty}x', 'show', values)).toBe('')
  })

  it('empties a link inside markup that a record value turns into script, and keeps the rest', () => {
    expect(fillPlaceholders('<p><a href="{show.url}">{show.title}</a></p>', 'show', values)).toBe('<p><a href="">Tom &amp; &lt;Jerry&gt;</a></p>')
    expect(fillPlaceholders("<p><a href='{show.url}'>x</a> <img src={show.url}></p>", 'show', values)).toBe('<p><a href="">x</a> <img src=""></p>')
    // Split over two values, or behind entities and whitespace, it is still a scheme.
    const split = { 'show.a': 'java', 'show.b': 'script:alert(1)' }
    expect(fillPlaceholders('<a HREF = " {show.a}{show.b}">x</a>', 'show', split)).toBe('<a HREF = "">x</a>')
    expect(fillPlaceholders('<a href="&#106;ava&Tab;{show.b}">x</a>', 'show', split)).toBe('<a href="">x</a>')
    // A record value cannot hide a scheme behind an entity: its & is escaped.
    expect(fillPlaceholders('<a href="{show.b}">x</a>', 'show', { 'show.b': '&#106;avascript:x' })).toBe('<a href="&amp;#106;avascript:x">x</a>')
    // Safe links, and text that only mentions a scheme, stay.
    expect(fillPlaceholders('<a href="/shows/{show.title}" data-x="javascript:">{show.url}</a>', 'show', { ...values, 'show.title': 'hamlet' })).toBe('<a href="/shows/hamlet" data-x="javascript:">javascript:alert(1)</a>')
    // Browsers also take a / before an attribute name.
    expect(fillPlaceholders('<a/href="{show.url}">x</a>', 'show', values)).toBe('<a/href="">x</a>')
  })

  it('writes a value for where it sits in markup', () => {
    const attack = { 'show.x': 'x onmouseover=alert(1)', 'show.code': '"; alert(1); "', 'show.title': 'Tom & <Jerry>' }
    // Quoted attributes: escaped, as in text.
    expect(fillPlaceholders('<img alt="{show.title}" title=\'{show.title}\'>', 'show', attack)).toBe('<img alt="Tom &amp; &lt;Jerry&gt;" title=\'Tom &amp; &lt;Jerry&gt;\'>')
    // Unquoted: a space would start an attribute of the value's own.
    expect(fillPlaceholders('<a title={show.x}>t</a>', 'show', attack)).toBe('<a title=x&#32;onmouseover&#61;alert(1)>t</a>')
    expect(fillPlaceholders('<a title = {show.x}>t</a>', 'show', attack)).toBe('<a title = x&#32;onmouseover&#61;alert(1)>t</a>')
    // Where attribute names go, in event handlers, srcdoc, script and style: nothing.
    expect(fillPlaceholders('<a {show.x}>t</a>', 'show', attack)).toBe('<a >t</a>')
    expect(fillPlaceholders('<b onclick="go(\'{show.code}\')" ONMOUSEOVER={show.code}>t</b>', 'show', attack)).toBe('<b onclick="go(\'\')" ONMOUSEOVER=>t</b>')
    expect(fillPlaceholders('<iframe srcdoc="{show.title}"></iframe>', 'show', attack)).toBe('<iframe srcdoc=""></iframe>')
    expect(fillPlaceholders('<script>var t = "{show.code}"</script><style>a{content:"{show.code}"}</style><p>{show.title}</p>', 'show', attack)).toBe(
      '<script>var t = ""</script><style>a{content:""}</style><p>Tom &amp; &lt;Jerry&gt;</p>',
    )
    // A > inside a quoted value does not end the tag.
    expect(fillPlaceholders('<a title="a>b" onclick="{show.code}">t</a>', 'show', attack)).toBe('<a title="a>b" onclick="">t</a>')
    // A comment is text.
    expect(fillPlaceholders('<!-- {show.title} --><p>x</p>', 'show', attack)).toBe('<!-- Tom &amp; &lt;Jerry&gt; --><p>x</p>')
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

describe('enclosingLoopSources', () => {
  const heading = { type: 'Heading', props: { id: 'h', text: '{show.title}' } }
  const data = {
    root: { props: {} },
    content: [
      { type: 'Heading', props: { id: 'outside' } },
      {
        type: 'Loop',
        props: {
          id: 'courses',
          source: 'courses',
          content: [{ type: 'Flex', props: { id: 'card', content: [{ type: 'Loop', props: { id: 'shows', source: 'shows', content: [heading] } }] } }],
        },
      },
      { type: 'Columns', props: { id: 'cols' } },
    ],
    zones: { 'cols:left': [{ type: 'Loop', props: { id: 'zoned', source: 'members', content: [{ type: 'Text', props: { id: 'z' } }] } }] },
  }

  it('lists the Loops around a block, outermost first', () => {
    expect(enclosingLoopSources(data, 'h')).toEqual(['courses', 'shows'])
    expect(enclosingLoopSources(data, 'card')).toEqual(['courses'])
  })

  it('finds Loops in legacy zones', () => {
    expect(enclosingLoopSources(data, 'z')).toEqual(['members'])
  })

  it('is empty outside a Loop, for the Loop itself and for unknown ids', () => {
    expect(enclosingLoopSources(data, 'outside')).toEqual([])
    expect(enclosingLoopSources(data, 'courses')).toEqual([])
    expect(enclosingLoopSources(data, 'nope')).toEqual([])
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

  it('offers the built-in presets, then the source\'s own, labelled by override, label or name', () => {
    const source = { fields: { title: true as const }, presets: { soon: { label: 'Soon', where: {} }, cheap: { where: {} } } }
    expect(sourcePresets(source)).toEqual(['all', 'soon', 'cheap'])
    expect(sourcePresets({ fields: { title: true } })).toEqual(['all'])
    const labels = mergeLoopLabels({ presets: { cheap: 'Günstig' } })
    expect(['all', 'soon', 'cheap', 'constructor'].map((name) => presetLabel(labels, source, name))).toEqual(['All', 'Soon', 'Günstig', 'constructor'])
  })

  it('words the order options by the field type', () => {
    const labels = mergeLoopLabels()
    const words = (kind: string) => orderOptions(labels, { value: 'f', label: 'Field', kind }).map((option) => option.label)
    expect(words('text')).toEqual(['Field, A–Z', 'Field, Z–A'])
    expect(words('date')).toEqual(['Field, earliest first', 'Field, latest first'])
    expect(words('number')).toEqual(['Field, lowest first', 'Field, highest first'])
    expect(orderOptions(labels, { value: 'f', label: 'Field', kind: 'date' }).map((option) => option.value)).toEqual(['asc:f', 'desc:f'])
  })

  it('reads the Show more choice, with true from older pages as card', () => {
    expect([undefined, false, 'no', 'text', 'card', true, 'other'].map(moreMode)).toEqual(['no', 'no', 'no', 'text', 'card', 'card', 'no'])
  })

  it('keeps English labels unless overridden', () => {
    const labels = mergeLoopLabels({ loop: 'Wiederholung', presets: { all: 'Alle', upcoming: 'Kommende' } })
    expect(labels.loop).toBe('Wiederholung')
    expect(labels.presets).toEqual({ all: 'Alle', upcoming: 'Kommende' })
  })
})

describe('appendToRichText', () => {
  it('puts the placeholder at the end of the last paragraph', () => {
    expect(appendToRichText('<p>One</p><h2>Two</h2><p>Three </p>', '{show.title}')).toBe('<p>One</p><h2>Two</h2><p>Three {show.title}</p>')
  })
  it('starts a paragraph when there is none', () => {
    expect(appendToRichText('', '{show.title}')).toBe('<p>{show.title}</p>')
  })
})

describe('shuffled', () => {
  it('keeps every item and does not change the input', () => {
    const items = [1, 2, 3, 4]
    const result = shuffled(items, () => 0)
    expect([...result].sort()).toEqual(items)
    expect(result).not.toEqual(items)
    expect(items).toEqual([1, 2, 3, 4])
  })
})
