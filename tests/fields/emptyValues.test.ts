// @vitest-environment happy-dom

/**
 * A field shows what is set, and nothing else. Changing one setting must not
 * bring along another, and opening a block must not change what is stored.
 */

import { act, createElement, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BackgroundField } from '../../src/fields/BackgroundField.js'
import { BorderField } from '../../src/fields/BorderField.js'
import { ColorPickerField } from '../../src/fields/ColorPickerField.js'
import { borderValueToCSS, type BorderValue } from '../../src/fields/shared.js'

let root: Root
let container: HTMLDivElement
let changes: unknown[]

/** Renders the field with `value` and, like Puck, with every value it changes to */
async function show(Field: ComponentType<any>, value: unknown) {
  const render = (next: unknown) => root.render(createElement(Field, {
    value: next,
    label: 'Setting',
    onChange: (changed: unknown) => { changes.push(changed); render(changed) },
  }))
  await act(async () => render(value))
}

const text = () => container.textContent!
const input = (label: string) => [...container.querySelectorAll('label')].find((element) => element.textContent === label)!.parentElement!.querySelector<HTMLInputElement>('input, select')!
const button = (label: string) => [...container.querySelectorAll('button')].find((element) => element.textContent === label || element.title === label)!

async function enter(element: HTMLInputElement, value: string) {
  await act(async () => {
    const prototype = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value)
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  changes = []
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

const all = { top: true, right: true, bottom: true, left: true }
const line = { style: 'solid', width: 2, color: { hex: '#ff0000', opacity: 100 }, radius: 4, sides: { ...all, left: false } } as BorderValue

describe('the border field', () => {
  it('says None when there is no border, and leaves out its color and sides', async () => {
    await show(BorderField, null)
    expect(input('Style').value).toBe('none')
    expect(input('Width (px)').value).toBe('0')
    expect(text()).not.toMatch(/Color|Sides|Preview/)
    expect(changes).toEqual([])
  })

  it('rounds the corners without adding a border', async () => {
    await show(BorderField, null)
    await enter(input('Radius (px)'), '12')
    expect(borderValueToCSS(changes.at(-1) as BorderValue)).toEqual({ borderRadius: '12px' })
    expect(input('Style').value).toBe('none')

    await enter(input('Radius (px)'), '0')
    expect(changes.at(-1)).toBeNull()
  })

  it.each([['Style', 'dashed', 'dashed', '1px'], ['Width (px)', '3', 'solid', '3px']])('makes a border on every side from its %s', async (label, value, style, width) => {
    await show(BorderField, null)
    await enter(input('Radius (px)'), '12')
    await enter(input(label), value)
    const css = borderValueToCSS(changes.at(-1) as BorderValue)!
    for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
      expect(css[`border${side}Style`]).toBe(style)
      expect(css[`border${side}Width`]).toBe(width)
    }
    expect(css.borderRadius).toBe('12px')
    expect(text()).toMatch(/Color.*Sides/)
  })

  it('keeps the corners when the border goes', async () => {
    await show(BorderField, line)
    await enter(input('Style'), 'none')
    expect(borderValueToCSS(changes.at(-1) as BorderValue)).toEqual({ borderRadius: '4px' })
  })

  it('shows a stored border as it is, and changes only what is edited', async () => {
    await show(BorderField, line)
    expect([input('Style').value, input('Width (px)').value, input('Radius (px)').value]).toEqual(['solid', '2', '4'])
    expect(changes).toEqual([])
    await enter(input('Radius (px)'), '6')
    expect(changes).toEqual([{ ...line, radius: 6 }])
  })

  it('shows a stored border with style None as no border, and does not touch it', async () => {
    await show(BorderField, { ...line, style: 'none' })
    expect([input('Style').value, input('Width (px)').value, input('Radius (px)').value]).toEqual(['none', '0', '0'])
    expect(changes).toEqual([])
    // Turning it on again brings back the settings it had
    await enter(input('Style'), 'solid')
    expect(changes).toEqual([line])
  })
})

describe('the color field', () => {
  it('does not show black when no color is set', async () => {
    await show(ColorPickerField, null)
    const picker = container.querySelector<HTMLInputElement>('input[type="color"]')!
    expect(picker.style.opacity).toBe('0')
    expect(container.querySelector<HTMLInputElement>('input[type="text"]')!.placeholder).toBe('No color')
    expect(changes).toEqual([])
  })

  it('shows the color that is set', async () => {
    await show(ColorPickerField, { hex: '#00ff00', opacity: 50 })
    const picker = container.querySelector<HTMLInputElement>('input[type="color"]')!
    expect(picker.value).toBe('#00ff00')
    expect(picker.style.opacity).not.toBe('0')
    expect(changes).toEqual([])
  })
})

describe('the background field', () => {
  it('shows the choices and nothing more when there is no background', async () => {
    await show(BackgroundField, null)
    expect(text()).toBe('SettingNoneSolidGradientImage')
    await act(async () => button('Solid').click())
    expect(text()).not.toContain('No background')
  })

  it('leaves a stored background alone', async () => {
    await show(BackgroundField, { type: 'solid', solid: { hex: '#123456', opacity: 100 } })
    expect(changes).toEqual([])
  })
})
