'use client'

import { useState, type CSSProperties, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { createUsePuck, useGetPuck } from '@puckeditor/core'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { Dropdown } from '../../fields/richtext/controls/DropdownPortal.js'
import type { LanguageState, NewBlocks, PageLanguage } from '../../types/languages.js'
import { overlayColors } from '../overlayColors.js'
import { addNewBlocks, planNewBlocks } from '../utils/addNewBlocks.js'

const usePuck = createUsePuck()

export const LANGUAGE_STATES: Record<LanguageState, string> = {
  published: 'Published',
  changed: 'Unpublished changes',
  draft: 'Draft',
  empty: 'No content yet',
}

const item: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  width: '100%',
  padding: '8px 12px',
  border: 'none',
  borderRadius: '4px',
  background: 'none',
  color: overlayColors.text,
  fontSize: '14px',
  textAlign: 'left',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
}

const highlight = {
  onMouseEnter: (e: MouseEvent<HTMLButtonElement>) => { e.currentTarget.style.backgroundColor = overlayColors.hover },
  onMouseLeave: (e: MouseEvent<HTMLButtonElement>) => { e.currentTarget.style.backgroundColor = 'transparent' },
}

const countOf = (count: number) => `${count} ${count === 1 ? 'block' : 'blocks'}`

/** Adds the blocks this language lacks. Rendered while the menu is open, so it counts what is on the screen. */
function AddBlocks({ blocks, from, onAdd }: { blocks: NewBlocks[]; from: string; onAdd: () => void }) {
  usePuck((state) => state.appState.data)
  const getPuck = useGetPuck()
  const { length } = planNewBlocks(getPuck(), blocks).ids
  if (!length) return null
  return (
    <div style={{ marginTop: '4px', paddingTop: '4px', borderTop: `1px solid ${overlayColors.border}` }}>
      <button
        type="button"
        data-payload-puck-add-blocks=""
        onClick={() => {
          onAdd()
          addNewBlocks(getPuck, blocks)
        }}
        {...highlight}
        style={item}
      >
        <Plus style={{ width: '16px', height: '16px', flexShrink: 0 }} />
        <span>
          Add {countOf(length)} from {from}
          <span style={{ display: 'block', fontSize: '12px', lineHeight: '16px', color: overlayColors.mutedText }}>Your translations stay as they are</span>
        </span>
      </button>
    </div>
  )
}

/** The language being edited, and the page's others with what there is in each. */
export function LanguageMenu({ languages, language, newBlocks, onChange, disabled, buttonStyle }: {
  languages: PageLanguage[]
  language: string
  /** What this language lacks */
  newBlocks?: NewBlocks[]
  onChange: (code: string) => void
  disabled: boolean
  buttonStyle: CSSProperties
}) {
  const [isOpen, setIsOpen] = useState(false)
  const current = languages.find(({ code }) => code === language)
  const nameOf = (code: string) => languages.find((other) => other.code === code)?.label ?? code

  return (
    <Dropdown
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      trigger={
        <button
          type="button"
          data-payload-puck-language=""
          aria-label={`Language: ${current?.label ?? language}`}
          title={current?.label}
          disabled={disabled}
          style={buttonStyle}
        >
          {/* Codes can be long, such as zh-Hant-HK */}
          <span data-payload-puck-language-code="" style={{ maxWidth: '64px', overflow: 'hidden', textOverflow: 'ellipsis' }}>{language.toUpperCase()}</span>
          <ChevronDown style={{ width: '14px', height: '14px', marginLeft: '4px', flexShrink: 0 }} />
        </button>
      }
    >
      <div data-payload-puck-languages="" style={{ padding: '4px', maxHeight: 'min(60vh, 480px)', overflowY: 'auto' }}>
        {languages.map(({ code, label, state, missing }) => (
          <button
            key={code}
            type="button"
            lang={code}
            aria-current={code === language || undefined}
            onClick={() => {
              setIsOpen(false)
              if (code !== language) onChange(code)
            }}
            {...highlight}
            style={item}
          >
            <Check style={{ width: '16px', height: '16px', flexShrink: 0, visibility: code === language ? 'visible' : 'hidden' }} />
            <span style={{ flex: 1, minWidth: '96px', fontWeight: code === language ? 600 : 400 }}>{label}</span>
            <span lang="en" style={{ fontSize: '12px', lineHeight: '16px', textAlign: 'right', color: overlayColors.mutedText }}>
              {LANGUAGE_STATES[state]}
              {/* The one being edited has a button for them below */}
              {missing && code !== language && <><br />{countOf(missing.count)} only in {nameOf(missing.from)}</>}
            </span>
          </button>
        ))}
        {newBlocks && current?.missing && <AddBlocks blocks={newBlocks} from={nameOf(current.missing.from)} onAdd={() => setIsOpen(false)} />}
      </div>
    </Dropdown>
  )
}

/** Says whose content is on the screen while the page has none in this language. */
export function BorrowedContentNotice({ language, from }: { language: string; from: string }) {
  const [isClosed, setIsClosed] = useState(false)
  if (isClosed || typeof document === 'undefined') return null
  return createPortal(
    <div
      role="status"
      data-payload-puck-borrowed-content=""
      style={{
        position: 'fixed',
        bottom: '24px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        gap: '16px',
        boxSizing: 'border-box',
        width: 'max-content',
        maxWidth: 'min(560px, calc(100vw - 32px))',
        padding: '12px 16px',
        borderRadius: '8px',
        border: `1px solid ${overlayColors.border}`,
        boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.25)',
        backgroundColor: overlayColors.background,
        color: overlayColors.text,
        fontSize: '14px',
        lineHeight: '20px',
      }}
    >
      <span>
        There is no content in {language} yet. You see the content in {from}, and saving stores it for {language}.
      </span>
      <button
        type="button"
        onClick={() => setIsClosed(true)}
        style={{
          flexShrink: 0,
          padding: '6px 12px',
          borderRadius: '6px',
          border: `1px solid ${overlayColors.border}`,
          backgroundColor: overlayColors.background,
          color: overlayColors.text,
          fontSize: '14px',
          fontWeight: 500,
          cursor: 'pointer',
        }}
      >
        OK
      </button>
    </div>,
    document.body,
  )
}
