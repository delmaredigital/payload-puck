/**
 * The rich-text sanitizer and the page-data walk that applies it.
 */

import type { ComponentData, Config, Data } from '@puckeditor/core'
import { htmlToDOM } from 'html-react-parser'
import { describe, expect, it } from 'vitest'

import {
  cssLength,
  HEADING_ELEMENTS,
  isContainedCssValue,
  safeElementName,
  isSafeCssValue,
  isSafeUrl,
  safeCssValue,
  sanitizeRichTextBlock,
  sanitizeRichTextData,
  sanitizeRichTextHtml,
  sanitizeStyleAttribute,
} from '../../src/sanitize/index.js'
import { withTemplateContent } from '../../src/fields/TemplateField.js'
import { cssPropertiesToString, dimensionsValueToCSS, paddingValueToCSS } from '../../src/fields/shared.js'

const clean = sanitizeRichTextHtml

describe('sanitizeRichTextHtml', () => {
  it('returns text without markup unchanged', () => {
    expect(clean('')).toBe('')
    expect(clean('plain text & more')).toBe('plain text & more')
    expect(clean('1 &lt; 2')).toBe('1 &lt; 2')
    expect(clean(undefined as unknown as string)).toBe('')
  })

  it('escapes text and attribute values on the way out', () => {
    expect(clean('<p>1 &lt; 2 &amp; 3 &gt; 2</p>')).toBe('<p>1 &lt; 2 &amp; 3 &gt; 2</p>')
    expect(clean('<p title="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;">x</p>'))
      .toBe('<p title="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;">x</p>')
  })

  it('removes script-running and document-loading elements with their contents', () => {
    expect(clean('<p>a</p><script>alert(1)</script><p>b</p>')).toBe('<p>a</p><p>b</p>')
    expect(clean('<<script>script>alert(1)<</script>/script>')).not.toMatch(/<script/i)
    expect(clean('<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>')).not.toMatch(/onerror|<img/i)
    expect(clean('<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>ok')).toBe('ok')
    expect(clean('<iframe src="https://example.com"></iframe><video src="x" onerror="alert(1)"></video>')).toBe('')
    expect(clean('<!-- c --><?xml version="1.0"?><![CDATA[x]]><p>a</p>')).not.toMatch(/<!--|<\?|CDATA/)
  })

  it('keeps the text of other unknown elements', () => {
    expect(clean('<form action="/x"><button onclick="alert(1)">Go</button></form><custom-el>hi</custom-el>')).toBe('Gohi')
    expect(clean('<font color="red"><center>old</center></font>')).toBe('old')
  })

  it('drops event handlers and attributes that are not allowed', () => {
    expect(clean('<p onclick="alert(1)" onmouseover="alert(1)" id="x" name="y" contenteditable="true" class="lead" data-type="note" aria-label="n">t</p>'))
      .toBe('<p class="lead" data-type="note" aria-label="n">t</p>')
    expect(clean('<img src="https://example.com/a.png" srcset="javascript:alert(1) 1x" onerror="alert(1)" alt="a" width="10">'))
      .toBe('<img src="https://example.com/a.png" alt="a" width="10">')
  })

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'java&#x0A;script:alert(1)',
    '&#106;avascript:alert(1)',
    '\u0001javascript:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'file:///etc/passwd',
    'blob:https://example.com/1',
  ])('removes an unsafe link target: %j', (href) => {
    expect(clean(`<a href="${href}">x</a>`)).toBe('<a>x</a>')
  })

  it.each(['https://example.com/a?b=1#c', 'http://example.com', '/relative/path', '#anchor', '?q=1', 'page.html', '//cdn.example.com/x', 'mailto:a@example.com', 'tel:+15551234567'])(
    'keeps a safe link target: %j',
    (href) => {
      expect(clean(`<a href="${href}">x</a>`)).toBe(`<a href="${href}">x</a>`)
    },
  )

  it('only loads images over http(s), relative URLs, or inline raster data', () => {
    expect(clean('<img src="/media/a.png">')).toBe('<img src="/media/a.png">')
    expect(clean('<img src="data:image/png;base64,iVBORw0KGgo=">')).toBe('<img src="data:image/png;base64,iVBORw0KGgo=">')
    expect(clean('<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">')).toBe('')
    expect(clean('<img src="javascript:alert(1)">')).toBe('')
    expect(clean('<img alt="no source">')).toBe('')
  })

  it('makes a new-window link safe and refuses odd targets', () => {
    expect(clean('<a href="https://example.com" target="_blank">x</a>')).toBe('<a href="https://example.com" target="_blank" rel="noopener noreferrer">x</a>')
    expect(clean('<a href="https://example.com" target="_blank" rel="nofollow">x</a>')).toBe('<a href="https://example.com" target="_blank" rel="nofollow noopener">x</a>')
    expect(clean('<a href="https://example.com" target="evil-frame">x</a>')).toBe('<a href="https://example.com">x</a>')
    expect(clean('<a href="https://example.com" target="_blank" rel="opener x-noopener">x</a>')).toBe('<a href="https://example.com" target="_blank" rel="x-noopener noopener">x</a>')
  })

  it('keeps a task-list checkbox, disabled, and no other input', () => {
    expect(clean('<ul data-type="taskList"><li data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>done</p></div></li></ul>'))
      .toBe('<ul data-type="taskList"><li data-checked="true"><label><input type="checkbox" checked="" disabled=""><span></span></label><div><p>done</p></div></li></ul>')
    expect(clean('<input type="text" name="password"><input type="image" src="x" formaction="javascript:alert(1)">')).toBe('')
  })

  it('keeps tables', () => {
    const table = '<table style="min-width: 50px"><colgroup><col style="min-width: 25px"></colgroup><tbody><tr><th colspan="2" rowspan="1"><p>h</p></th></tr><tr><td colspan="1" rowspan="1" colwidth="100"><p>c</p></td></tr></tbody></table>'
    expect(clean(table)).toBe(table)
  })

  it('is idempotent, and its output holds only allowed elements and no handlers', () => {
    const hostile = [
      '<p><svg><style><img src=x onerror=alert(1)></style></svg></p>',
      '<a href="https://example.com" onclick=alert(1) style="position:fixed;inset:0;color:red">cover</a>',
      '<div><p>unclosed <b>bold <i>italic</p></div><table><tr><td>cell',
      '<img src="x" onerror="alert(1)"//><img src=`x` onerror=alert(1)>',
      '<p style="color: red; background: url(https://evil.example/x); width: expression(alert(1))">x</p>',
      '<details open ontoggle="alert(1)"><summary>s</summary>d</details>',
      // Unclosed, so it swallows whatever follows: keep it last
      '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">',
    ].join('')
    const once = clean(hostile)
    expect(clean(once)).toBe(once)
    expect(once).not.toMatch(/evil\.example|expression|position/)

    const seen: string[] = []
    const walk = (nodes: unknown[]) => {
      for (const node of nodes as { type: string; name?: string; attribs?: Record<string, string>; children?: unknown[] }[]) {
        if (node.type === 'text') continue
        expect(node.type).toBe('tag')
        seen.push(node.name!)
        for (const name of Object.keys(node.attribs ?? {})) expect(name).not.toMatch(/^on/i)
        walk(node.children ?? [])
      }
    }
    walk(htmlToDOM(once))
    expect(seen).toContain('a')
    for (const name of seen) expect(['p', 'a', 'div', 'b', 'i', 'table', 'tbody', 'tr', 'td', 'img', 'details', 'summary']).toContain(name)
  })

  it('reduces absurdly nested markup to its text without parsing it', () => {
    const started = Date.now()
    expect(clean('<div>'.repeat(20000) + 'x &amp; y' + '</div>'.repeat(20000))).toBe('x &amp;amp; y')
    expect(clean('<b><i>'.repeat(200000) + '<img src=x onerror=alert(1)>')).toBe('')
    expect(clean('<b><i>'.repeat(200000) + 'x<script')).toBe('x')
    expect(Date.now() - started).toBeLessThan(2000)
    // Ordinary nesting is parsed
    const nested = '<ul><li>'.repeat(40) + 'x' + '</li></ul>'.repeat(40)
    expect(clean(nested)).toBe(nested)
  })

  it('drops Puck editor hooks and normalizes carriage returns', () => {
    expect(clean('<div data-puck-component="x" data-puck-dropzone="y" data-type="note">t</div>')).toBe('<div data-type="note">t</div>')
    expect(clean('<p title="a\rb">x\r\ny</p>')).toBe('<p title="a\nb">x\ny</p>')
  })

  it('lets a caller change the attributes it writes, escaped', () => {
    expect(clean('<p class="a" style="color: red">x</p>', { attributes: (tag, attrs) => [['style', `margin:0;font-family:'A "B"'`], ...attrs.filter(([n]) => n !== 'style')] }))
      .toBe(`<p style="margin:0;font-family:'A &quot;B&quot;'" class="a">x</p>`)
  })
})

describe('style values', () => {
  it('keeps formatting declarations and drops the rest', () => {
    expect(sanitizeStyleAttribute('color: rgba(255, 0, 0, 0.5); font-size: 1.25rem; text-align:center')).toBe('color: rgba(255, 0, 0, 0.5); font-size: 1.25rem; text-align: center')
    expect(sanitizeStyleAttribute("font-family: 'Times New Roman', serif; width: calc(100% - 2rem); color: var(--brand)")).toBe("font-family: 'Times New Roman', serif; width: calc(100% - 2rem); color: var(--brand)")
    expect(sanitizeStyleAttribute('position: fixed; inset: 0; z-index: 9999; display: none; background: url(//evil.example/x)')).toBe('')
    expect(sanitizeStyleAttribute('color: red; background-color: url(https://evil.example/x); width: expression(alert(1)); color: u\\72l(x)')).toBe('color: red')
    expect(sanitizeStyleAttribute('behavior: url(x.htc); -moz-binding: url(x)')).toBe('')
  })

  it('isSafeCssValue refuses anything that fetches or escapes its declaration', () => {
    for (const value of ['16px', '1.5', '#333333', 'rgb(0 0 0 / 50%)', "'Courier New', Courier, monospace", 'bold', 'calc(1rem + 2px)', 12]) {
      expect(isSafeCssValue(value), String(value)).toBe(true)
    }
    for (const value of ['url(x)', 'URL (x)', 'image-set("x" 1x)', 'red; position: fixed', 'red} body{x', '16px"><img>', "16px'", '\\75rl(x)', 'red /* x', '@import x', 'expression(1)', 'a:b', NaN, null, undefined, {}]) {
      expect(isSafeCssValue(value), String(value)).toBe(false)
    }
    expect(safeCssValue(' 18px ', '16px')).toBe('18px')
    expect(safeCssValue('18px;x', '16px')).toBe('16px')
    expect(safeCssValue('', '16px')).toBe('16px')
  })

  it('isContainedCssValue allows what blocks use and refuses a value that writes its own rules', () => {
    for (const value of ['10px', 'url(https://example.com/a.png?x=1;y=2)', 'url("a;b.png")', 'linear-gradient(90deg, rgba(0,0,0,.5) 0%, #fff 100%)', 'translate(10px, 5%) rotate(3deg)', '0 4px 6px rgb(0 0 0 / 10%)', 0]) {
      expect(isContainedCssValue(value), String(value)).toBe(true)
    }
    for (const value of ['px + url(a"b) ; position: fixed; x: "c)', "url(a'b) ; x: 'c)", '10px} body{color:red', '10px; position:fixed', 'red</style>', 'url(x', 'x)', '"unclosed', '@import url(x)', 'a\\7d b', 'a\nb', 'a /* b']) {
      expect(isContainedCssValue(value), String(value)).toBe(false)
    }
    expect(cssPropertiesToString({ padding: '10px', margin: '0} body{color:red', backgroundImage: 'url(/a.png)' }))
      .toBe('padding: 10px; background-image: url(/a.png)')
  })

  it('cssLength and safeElementName take nothing but a number, a unit and a known tag', () => {
    expect(cssLength(12, 'rem')).toBe('12rem')
    expect(cssLength('1.5', '%')).toBe('1.5%')
    expect(cssLength(1, 'px;position:fixed;inset:0')).toBe('1px')
    expect(cssLength('1px;position:fixed', 'px')).toBe('0px')
    expect(cssLength(undefined, undefined)).toBe('0px')
    expect(paddingValueToCSS({ top: 1, right: 1, bottom: 1, left: 1, unit: 'px;position:fixed' as never, linked: true })).toBe('1px')
    expect(dimensionsValueToCSS({ mode: 'custom', maxWidth: { value: 5, unit: 'px;position:fixed;inset:0' as never, enabled: true } } as never))
      .toEqual({ width: '100%', maxWidth: '5px' })
    expect(safeElementName('script', HEADING_ELEMENTS, 'h2')).toBe('h2')
    expect(safeElementName('h5', HEADING_ELEMENTS, 'h2')).toBe('h5')
    expect(safeElementName(['h1'], HEADING_ELEMENTS, 'h2')).toBe('h2')
  })

  it('isSafeUrl', () => {
    expect(isSafeUrl('https://example.com')).toBe(true)
    expect(isSafeUrl('mailto:a@example.com', 'image')).toBe(false)
    expect(isSafeUrl('jav​ascript:alert(1)')).toBe(false)
    expect(isSafeUrl(null)).toBe(false)
  })
})

describe('sanitizeRichTextData', () => {
  const config = {
    root: { fields: { intro: { type: 'richtext' }, title: { type: 'text' } } },
    components: {
      Note: {
        fields: {
          body: { type: 'richtext' },
          title: { type: 'text' },
          items: { type: 'array', arrayFields: { text: { type: 'richtext' }, label: { type: 'text' } } },
          box: { type: 'object', objectFields: { text: { type: 'richtext' } } },
          content: { type: 'slot' },
        },
        render: () => null,
      },
      Plain: { fields: { html: { type: 'textarea' } }, render: () => null },
    },
  } as unknown as Config

  const bad = '<p>ok</p><img src=x onerror=alert(1)><script>alert(1)</script>'
  const good = '<p>ok</p><img src="x">'

  it('sanitizes richtext fields at every depth and nothing else', () => {
    const data = {
      root: { props: { intro: bad, title: bad } },
      content: [
        {
          type: 'Note',
          props: {
            id: 'a',
            body: bad,
            title: bad,
            items: [{ text: bad, label: bad }],
            box: { text: bad },
            content: [{ type: 'Note', props: { id: 'b', body: bad } }, { type: 'Plain', props: { id: 'c', html: bad } }],
          },
        },
        { type: 'Unknown', props: { id: 'd', body: bad } },
      ],
      zones: { 'a:legacy': [{ type: 'Note', props: { id: 'e', body: bad } }] },
    } as unknown as Data

    const out = sanitizeRichTextData(data, config) as any
    expect(out.root.props).toEqual({ intro: good, title: bad })
    const note = out.content[0].props
    expect(note.body).toBe(good)
    expect(note.title).toBe(bad)
    expect(note.items).toEqual([{ text: good, label: bad }])
    expect(note.box).toEqual({ text: good })
    expect(note.content[0].props.body).toBe(good)
    expect(note.content[1].props.html).toBe(bad)
    expect(out.content[1].props.body).toBe(bad)
    expect(out.zones['a:legacy'][0].props.body).toBe(good)
    // The input is not mutated
    expect((data as any).content[0].props.body).toBe(bad)
  })

  it('drops a richtext value that is neither a string nor a TipTap document', () => {
    const doc = { type: 'doc', content: [] }
    const data = {
      root: { props: { intro: [bad] } },
      content: [{ type: 'Note', props: { id: 'a', body: [bad], items: [{ text: 5 }, { text: doc }, { text: null }], box: { text: { html: bad } } } }],
    } as unknown as Data
    const out = sanitizeRichTextData(data, config) as any
    expect(out.root.props.intro).toBe('')
    expect(out.content[0].props.body).toBe('')
    expect(out.content[0].props.items).toEqual([{ text: '' }, { text: doc }, { text: null }])
    expect(out.content[0].props.box.text).toBe('')
  })

  it('returns clean data as the same objects', () => {
    const doc = { type: 'doc', content: [] }
    const data = {
      root: { props: { intro: '<p>hi</p>', title: 't' } },
      content: [{ type: 'Note', props: { id: 'a', body: '<p>fine</p>', items: [{ text: 'plain' }], box: { text: doc }, content: [] } }],
      zones: {},
    } as unknown as Data
    expect(sanitizeRichTextData(data, config)).toBe(data)
    const block = data.content[0]
    expect(sanitizeRichTextBlock(block, config)).toBe(block)
  })

  it('a block type can bring its own sanitizer, or turn sanitizing off, for its own fields only', () => {
    const embed = '<p>ok</p><iframe src="https://www.youtube.com/embed/abc"></iframe><script>alert(1)</script>'
    const withOption = (sanitize: unknown) =>
      ({
        components: {
          ...config.components,
          Embed: { fields: { body: { type: 'richtext' }, content: { type: 'slot' } }, richText: { sanitize }, render: () => null },
        },
      }) as unknown as Config
    const data = {
      root: { props: {} },
      content: [{ type: 'Embed', props: { id: 'a', body: embed, content: [{ type: 'Note', props: { id: 'b', body: embed } }] } }],
    } as unknown as Data
    const body = (c: Config) => (sanitizeRichTextData(data, c) as any).content[0].props

    const own = body(withOption((html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '')))
    expect(own.body).toBe('<p>ok</p><iframe src="https://www.youtube.com/embed/abc"></iframe>')
    // Blocks inside its slots keep their own setting
    expect(own.content[0].props.body).toBe('<p>ok</p>')

    expect(body(withOption(false)).body).toBe(embed)
    expect(body(withOption(false)).content[0].props.body).toBe('<p>ok</p>')
    // A sanitizer that doesn't return a string falls back to the allowlist
    expect(body(withOption(() => undefined)).body).toBe('<p>ok</p>')
    expect(body(withOption(true)).body).toBe('<p>ok</p>')
  })

  it('tolerates malformed data', () => {
    for (const data of [null, undefined, {}, { content: 'x' }, { content: [null, 1, { type: 'Note' }, { type: 'Note', props: null }] }, { root: null, zones: { z: null } }]) {
      expect(() => sanitizeRichTextData(data as unknown as Data, config)).not.toThrow()
    }
  })

  it('a loaded template has its rich text sanitized', () => {
    const block = { type: 'Template', props: { id: 't', content: [] } } as ComponentData
    const loaded = withTemplateContent(block, [{ type: 'Note', props: { id: 'x', body: bad } }], 'tpl-1', config)
    expect((loaded.props.content as ComponentData[])[0].props.body).toBe(good)
  })
})
