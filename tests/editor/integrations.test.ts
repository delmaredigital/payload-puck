// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ComponentConfig, Config, Data, Plugin } from '@puckeditor/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PuckEditor, type PuckEditorProps } from '../../src/editor/PuckEditor.js'
import { PuckConfigProvider, usePuckConfig, type PuckConfigContextValue } from '../../src/views/PuckConfigContext.js'
import { applyIntegrations, resetIntegrationWarningsForTests, type PuckIntegration } from '../../src/config/merge.js'
import { previewLoaders, type PreviewConfig } from '../../src/editor/integration.js'
import { isWrapped } from '../visibility/isWrapped.js'
import type { ThemeConfig } from '../../src/theme/types.js'

const capture = vi.hoisted(() => ({ props: null as PuckEditorProps | null }))
vi.mock('next/dynamic', () => ({
  default: () => (props: PuckEditorProps) => { capture.props = props; return null },
}))

const dummy: ComponentConfig<any> = { label: 'Dummy', render: function DummyBlock() { return createElement('div') } }

/**
 * The editor adds show/hide to every block, so a block is a wrapped copy of
 * the one passed in: identify it by its (unique) label.
 */
function expectBlock(component: ComponentConfig<any> | undefined, original: ComponentConfig<any>) {
  expect(isWrapped(component)).toBe(true)
  expect(component?.label).toBe(original.label)
  // The wrapper is named after the render it wraps, so this proves it wraps the original
  expect(original.render.name).toMatch(/Block$/)
  expect((component?.render as { displayName?: string }).displayName).toBe(`BlockVisibility(${original.render.name})`)
}
const config: Config = { components: {} }
const initialData = { content: [], root: { props: {} } }
const props: PuckEditorProps = { pageId: '1', pageTitle: 'Dummy', pageSlug: 'dummy', initialData, config }
let root: Root
let container: HTMLDivElement
let context: PuckConfigContextValue

function ContextReader() { context = usePuckConfig(); return null }
function render(
  editor: Partial<PuckEditorProps> = {},
  integrations?: readonly PuckIntegration[],
  plugins?: Plugin[],
  providerConfig: Config = config,
  theme?: ThemeConfig,
) {
  act(() => {
    root.render(createElement(StrictMode, null, createElement(PuckConfigProvider, {
      config: providerConfig, integrations, plugins, theme,
      children: [createElement(ContextReader, { key: 'context' }), createElement(PuckEditor, { ...props, ...editor, key: 'editor' })],
    })))
  })
  return capture.props!
}

beforeEach(() => {
  resetIntegrationWarningsForTests()
  capture.props = null
  vi.stubEnv('NODE_ENV', 'development')
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('editor integrations', () => {
  it('passes the provider theme to the implementation when no theme prop is set', () => {
    const theme: ThemeConfig = { focusRingColor: 'focus:ring-brand' }
    const result = render({}, undefined, undefined, config, theme)
    expect(result.theme).toBe(theme)
  })

  it('prefers the admin view theme prop over the provider theme', () => {
    const pluginTheme: ThemeConfig = { focusRingColor: 'focus:ring-plugin' }
    const providerTheme: ThemeConfig = { focusRingColor: 'focus:ring-provider' }
    const result = render({ theme: pluginTheme }, undefined, undefined, config, providerTheme)
    expect(result.theme).toBe(pluginTheme)
  })

  it('passes provider integration components to the implementation with a context-only config', () => {
    expect(config.components).not.toHaveProperty('DummyBlock')
    const result = render({ config: undefined }, [{
      name: 'dummy', components: { DummyBlock: dummy },
    }])

    expect(context.config).toBe(config)
    expectBlock(result.config?.components.DummyBlock, dummy)
    expect(config.components).not.toHaveProperty('DummyBlock')
  })

  it('keeps every preview loader, once each, through the rest of the editor config setup', () => {
    const forms: PuckIntegration = { name: 'forms', components: { FormBlock: dummy }, preview: { load: (data) => data } }
    const maps: PuckIntegration = { name: 'maps', preview: { load: (data) => data } }
    const result = render({ integrations: [forms, maps], hasPageTree: true, enableAi: true }, [forms])
    expect((result.config as PreviewConfig)[previewLoaders]).toHaveLength(2)
  })

  it.each(['slot', 'zone'] as const)('resolves template content in a %s against the page editor config', (location) => {
    const template: ComponentConfig<any> = {
      label: 'Template',
      fields: { content: { type: 'slot' } },
      render: function TemplateBlock() { return createElement('div') },
    }
    const hostConfig: Config = { components: { Template: template } }
    const nested = { type: 'DummyBlock', props: { id: 'dummy-1' } }
    const data: Data = {
      root: { props: {} },
      content: [{ type: 'Template', props: {
        id: 'template-1', content: location === 'slot' ? [nested] : [],
      } }],
      ...(location === 'zone' ? { zones: { 'template-1:content': [nested] } } : {}),
    }
    const result = render({ config: undefined, initialData: data }, [{
      name: 'dummy', components: { DummyBlock: dummy },
    }], undefined, hostConfig)

    expect(result.initialData).toBe(data)
    expect(context.config).toBe(hostConfig)
    expect(hostConfig.components).not.toHaveProperty('DummyBlock')
    const parent = result.initialData.content[0]
    const children = location === 'slot'
      ? parent.props.content
      : result.initialData.zones!['template-1:content']
    expectBlock(result.config?.components[parent.type], template)
    expect(children).toEqual([nested])
    for (const child of children) {
      expectBlock(result.config?.components[child.type], dummy)
    }
  })

  it('keeps prop, context, then integration plugin order and copies readonly inputs', () => {
    const prop: Plugin = { name: 'prop' }
    const fromContext: Plugin = { name: 'context' }
    const fromBundle: Plugin = { name: 'bundle' }
    const fromPropBundle: Plugin = { name: 'prop-bundle' }
    const bundlePlugins = Object.freeze([fromBundle])
    const result = render({ plugins: [prop], integrations: [{ name: 'prop-dummy', plugins: [fromPropBundle] }] }, [
      { name: 'dummy', plugins: bundlePlugins },
    ], [fromContext])
    expect(result.plugins).toEqual([prop, fromContext, fromBundle, fromPropBundle])
    expect(result.plugins).not.toBe(bundlePlugins)
    expect(bundlePlugins).toEqual([fromBundle])
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('keeps prop and context plugins sharing a name without integrations or warnings', () => {
    const prop: Plugin = { name: 'shared' }
    const fromContext: Plugin = { name: 'shared' }
    const result = render({ plugins: [prop] }, undefined, [fromContext])
    expect(result.plugins).toHaveLength(2)
    expect(result.plugins && result.plugins[0]).toBe(prop)
    expect(result.plugins && result.plugins[1]).toBe(fromContext)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('dedupes named integration plugins, first wins, and warns', () => {
    const first: Plugin = { name: 'shared' }
    const result = render({ plugins: [first] }, [{
      name: 'dummy', plugins: [{ name: 'shared' }, { name: 'unique' }, { name: 'unique' }],
    }], [{ name: 'shared' }])
    expect(result.plugins).toEqual([first, { name: 'shared' }, { name: 'unique' }])
    expect(console.warn).toHaveBeenCalledTimes(2)
    expect(console.warn).toHaveBeenCalledWith('[payload-puck] integration "dummy": plugin "shared" duplicate; skipped')
    expect(console.warn).toHaveBeenCalledWith('[payload-puck] integration "dummy": plugin "unique" duplicate; skipped')
  })

  it('keeps both unnamed plugins', () => {
    const first: Plugin = {}
    const second: Plugin = {}
    const result = render({}, [{ name: 'dummy', plugins: [first, second] }])
    expect(result.plugins).toEqual([first, second])
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('disables every plugin with false but still applies components', () => {
    const result = render({ plugins: false }, [{
      name: 'dummy', components: { DummyBlock: dummy }, plugins: [{ name: 'bundle' }],
    }], [{ name: 'context' }])
    expect(result.plugins).toBe(false)
    expectBlock(result.config?.components.DummyBlock, dummy)
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(
      '[payload-puck] integration "dummy": plugins disabled by plugins={false}; skipped',
    )
  })

  it('shares warning suppression with config helpers across StrictMode memo recomputes and remounts', () => {
    const host: ComponentConfig<any> = { render: () => createElement('div') }
    const hostConfig: Config = { components: { DummyBlock: host } }
    const integration: PuckIntegration = {
      name: 'dummy', components: { DummyBlock: dummy }, plugins: [{ name: 'shared' }],
    }
    applyIntegrations(hostConfig, [integration])
    for (let i = 0; i < 2; i++) {
      render({ config: hostConfig, plugins: [{ name: 'shared' }] }, [integration])
      render({ config: hostConfig, plugins: false }, [integration])
    }
    act(() => root.unmount())
    root = createRoot(container)
    render({ config: hostConfig, plugins: [{ name: 'shared' }] }, [integration])
    render({ config: hostConfig, plugins: false }, [integration])
    expect(console.warn).toHaveBeenCalledTimes(3)
    expect(console.warn).toHaveBeenCalledWith(
      '[payload-puck] integration "dummy": component "DummyBlock" already defined by the host; skipped',
    )
    expect(console.warn).toHaveBeenCalledWith(
      '[payload-puck] integration "dummy": plugin "shared" duplicate; skipped',
    )
    expect(console.warn).toHaveBeenCalledWith(
      '[payload-puck] integration "dummy": plugins disabled by plugins={false}; skipped',
    )
  })

  it('keeps no-integration behavior and does not warn for bundles without plugins', () => {
    expect(render().config).toBe(config)
    expect(render().plugins).toBeUndefined()
    expect(render({ plugins: false }, [{ name: 'dummy', components: { DummyBlock: dummy } }]).plugins).toBe(false)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('silences plugin warnings in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const integrations = [{ name: 'dummy', plugins: [{ name: 'same' }, { name: 'same' }] }]
    expect(render({}, integrations).plugins).toHaveLength(1)
    expect(render({ plugins: false }, integrations).plugins).toBe(false)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('keeps config, plugin array and provider context identity stable across re-renders', () => {
    const integrations: readonly PuckIntegration[] = Object.freeze([{
      name: 'dummy', components: { DummyBlock: dummy }, plugins: Object.freeze([{ name: 'bundle' }]),
    }])
    const editor = { integrations: Object.freeze([{ name: 'prop-dummy', plugins: [{ name: 'prop-bundle' }] }]) }
    const first = render(editor, integrations)
    const firstContext = context
    const second = render(editor, integrations)
    expect(second.config).toBe(first.config)
    expect(second.plugins).toBe(first.plugins)
    expect(context).toBe(firstContext)
    expect(context.integrations).toBe(integrations)
  })

  it('updates config, plugins and provider context when integrations change', () => {
    render({}, [{ name: 'first' }])
    const firstContext = context
    const firstConfig = capture.props!.config
    const next: readonly PuckIntegration[] = [{ name: 'second', components: { DummyBlock: dummy }, plugins: [{ name: 'next' }] }]
    const result = render({}, next)
    expect(context).not.toBe(firstContext)
    expect(context.integrations).toBe(next)
    expect(result.config).not.toBe(firstConfig)
    expectBlock(result.config?.components.DummyBlock, dummy)
    expect(result.plugins).toEqual([{ name: 'next' }])
  })

  it('applies context components first, then prop components, after the host config', () => {
    const other: ComponentConfig<any> = { label: 'Other', render: () => createElement('div') }
    const result = render({ integrations: [{ name: 'prop', components: { DummyBlock: other } }] }, [
      { name: 'context', components: { DummyBlock: dummy } },
    ])
    expectBlock(result.config?.components.DummyBlock, dummy)
    expect(console.warn).toHaveBeenCalledTimes(1)
  })

  it('applies integration components before AI configuration', () => {
    const result = render({
      enableAi: true,
      aiComponentInstructions: { DummyBlock: { ai: { instructions: 'Dummy instructions' } } },
    }, [{ name: 'dummy', components: { DummyBlock: dummy } }])
    expect(result.config?.components.DummyBlock).toMatchObject({ ai: { instructions: 'Dummy instructions' } })
  })
})

it('keeps integration arrays inside the editor memos with raw input dependencies', () => {
  const source = readFileSync(resolve('src/editor/PuckEditor.tsx'), 'utf8')
  for (const name of ['mergedPlugins', 'finalConfig']) {
    const memo = source.match(new RegExp(`const ${name} = useMemo\\(\\(\\) => \\{([\\s\\S]*?)\\n  \\}, \\[([^\\]]*)\\]\\)`))
    expect(memo, name).not.toBeNull()
    expect(memo![1]).toContain('...(integrationsFromContext || [])')
    expect(memo![1]).toContain('...(integrations || [])')
    expect(memo![2].split(',').map((part) => part.trim())).toEqual(expect.arrayContaining(['integrations', 'integrationsFromContext']))
  }
})

it('places merged plugins between heading analyzer and version history / AI in the implementation', () => {
  const source = readFileSync(resolve('src/editor/PuckEditorImpl.client.tsx'), 'utf8')
  expect(source).toContain('const defaultPlugins: PuckPlugin[] = [headingAnalyzer]')
  const memo = source.slice(source.indexOf('const resolvedPlugins = useMemo('), source.indexOf('const editorContent ='))
  expect(memo).toContain('if (plugins === false) return undefined')
  expect(memo).toContain('[...defaultPlugins, ...plugins]')
  expect(memo.indexOf('base.push(versionHistoryPlugin)')).toBeLessThan(memo.indexOf('base.push(aiPlugin)'))
})
