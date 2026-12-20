/**
 * Text Component - Puck Configuration
 *
 * Simple paragraph text with customizable styling.
 */

import type React from 'react'
import { textBindings } from '../../config/bindings.js'
import type { ComponentConfig } from '@puckeditor/core'
import {
  textSizeField,
  textSizeMap,
  alignmentMap,
  cn,
  marginValueToCSS,
  paddingValueToCSS,
  colorValueToCSS,
  dimensionsValueToCSS,
  type PaddingValue,
  type ColorValue,
  type DimensionsValue,
  type AnimationValue,
} from '../../fields/shared.js'
import { AnimatedWrapper } from '../AnimatedWrapper.js'
import { createMarginField } from '../../fields/MarginField.js'
import { createPaddingField } from '../../fields/PaddingField.js'
import { createColorPickerField } from '../../fields/ColorPickerField.js'
import { createAlignmentField, type Alignment } from '../../fields/AlignmentField.js'
import { createDimensionsField } from '../../fields/DimensionsField.js'
import { createAnimationField } from '../../fields/AnimationField.js'
import { createResetField } from '../../fields/ResetField.js'
import { createFieldLayout } from '../../fields/fieldLayout.js'

export interface TextProps {
  content: string
  /** `keep` shows the line breaks in `content`. */
  lineBreaks?: 'ignore' | 'keep'
  size: string
  alignment: Alignment | null
  textColor: ColorValue | null
  dimensions: DimensionsValue | null
  animation: AnimationValue | null
  margin: PaddingValue | null
  customPadding: PaddingValue | null
}

const defaultProps: TextProps = {
  content: 'Enter your text here...',
  lineBreaks: 'ignore',
  size: 'base',
  alignment: null,
  textColor: null,
  dimensions: null,
  animation: null,
  margin: null,
  customPadding: null,
}

export const TextConfig: ComponentConfig = {
  collectionBindings: textBindings,
  label: 'Text',
  fields: {
    _reset: createResetField({ defaultProps }),
    content: {
      type: 'textarea',
      label: 'Content',
    },
    lineBreaks: {
      type: 'radio',
      label: 'Line Breaks',
      options: [
        { label: 'Ignore', value: 'ignore' },
        { label: 'Keep', value: 'keep' },
      ],
    },
    size: textSizeField,
    textColor: createColorPickerField({ label: 'Text Color' }),
    dimensions: createDimensionsField({ label: 'Dimensions' }),
    alignment: createAlignmentField({ label: 'Alignment' }),
    animation: createAnimationField({ label: 'Animation' }),
    // Spacing (grouped at bottom)
    margin: createMarginField({ label: 'Margin' }),
    customPadding: createPaddingField({ label: 'Padding' }),
  },
  renderFields: createFieldLayout({
    pinned: ['_reset'],
    tabs: [
      { label: 'General', fields: ['content', 'lineBreaks', 'size'] },
      { label: 'Style', fields: ['textColor', 'animation'] },
      { label: 'Layout', fields: ['dimensions', 'alignment', 'margin', 'customPadding'] },
    ],
  }),
  defaultProps,
  render: ({ content, lineBreaks, size, alignment, textColor, dimensions, animation, margin, customPadding }) => {
    const dimensionsStyles = dimensions ? dimensionsValueToCSS(dimensions) : undefined

    const style: React.CSSProperties = {
      ...dimensionsStyles,
    }
    const marginCSS = marginValueToCSS(margin)
    if (marginCSS) {
      style.margin = marginCSS
    }
    const paddingCSS = paddingValueToCSS(customPadding)
    if (paddingCSS) {
      style.padding = paddingCSS
    }
    // Apply text color from ColorValue
    const colorCSS = colorValueToCSS(textColor)
    if (colorCSS) {
      style.color = colorCSS
    }

    if (lineBreaks === 'keep') {
      style.whiteSpace = 'pre-line'
    }

    const alignmentValue = alignment ?? 'left'

    return (
      <AnimatedWrapper animation={animation}>
        <p
          className={cn(
            textSizeMap[size] || textSizeMap.base,
            alignmentMap[alignmentValue] || alignmentMap.left
          )}
          style={Object.keys(style).length > 0 ? style : undefined}
        >
          {content}
        </p>
      </AnimatedWrapper>
    )
  },
}
