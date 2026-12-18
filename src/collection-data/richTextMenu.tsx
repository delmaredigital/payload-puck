'use client'

import type { Editor } from '@tiptap/core'
import type { CollectionLabels } from './labels.js'
import type { CollectionSourceDescription } from './query.js'

type Props = {
  editor: Editor
  source: CollectionSourceDescription
  labels: CollectionLabels
  style: object
}

const HTML_PREFIX = 'html:'

/**
 * The Rich Text menu's record field list: a field as text at the cursor, or a
 * rich text field whole as a block. Inserts the record nodes, never text.
 */
export function RecordFieldSelect({ editor, source, labels, style }: Props) {
  const text = source.placeholders.filter(({ variant }) => variant !== 'html')
  const whole = source.placeholders.filter(({ variant }) => variant === 'html')
  const insert = (key: string) => {
    if (!key) return
    // Puck keeps an edit only while its editor has focus. The focus command
    // waits a frame, so focus the view now, at the kept selection.
    editor.view.focus()
    const chain = editor.chain()
    if (key.startsWith(HTML_PREFIX)) chain.insertCollectionContent(key.slice(HTML_PREFIX.length)).run()
    else chain.insertCollectionField(key).run()
  }
  const name = ({ label, variant }: (typeof text)[number]) =>
    variant === 'url' ? labels.variants.url : variant && variant !== 'html' ? label + ' · ' + labels.variants[variant] : label
  return (
    <select aria-label={labels.insertRecordField} value="" onChange={(e) => insert(e.target.value)}
      style={{ ...style, marginTop: 6, color: 'var(--puck-color-azure-04, #0056a4)' }}>
      <option value="">{'+ ' + labels.insertRecordField}</option>
      {text.map((field) => <option key={field.key} value={field.key}>{name(field)}</option>)}
      {whole.length > 0 && (
        <optgroup label={labels.insertRecordContent}>
          {whole.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
        </optgroup>
      )}
    </select>
  )
}
