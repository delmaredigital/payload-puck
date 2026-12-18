/**
 * Button Component - Puck Configuration
 *
 * CTA button with customizable styling and link support.
 */

import { buttonBindings } from '../../config/bindings.js'
import type { ComponentConfig } from '@puckeditor/core'
import {
  buttonVariantField,
  cn,
  marginValueToCSS,
  paddingValueToCSS,
  colorValueToCSS,
  borderValueToCSS,
  transformValueToCSS,
  type PaddingValue,
  type ColorValue,
  type BorderValue,
  type AnimationValue,
  type TransformValue,
} from '../../fields/shared.js'
import { AnimatedWrapper } from '../AnimatedWrapper.js'
import { createMarginField } from '../../fields/MarginField.js'
import { createColorPickerField } from '../../fields/ColorPickerField.js'
import { createBorderField } from '../../fields/BorderField.js'
import { createPaddingField } from '../../fields/PaddingField.js'
import { createAlignmentField, type Alignment } from '../../fields/AlignmentField.js'
import { createSizeField, sizeValueToCSS, getSizeClasses, type SizeValue } from '../../fields/SizeField.js'
import { createAnimationField } from '../../fields/AnimationField.js'
import { createTransformField } from '../../fields/TransformField.js'
import { createResetField } from '../../fields/ResetField.js'
import {
  DEFAULT_BUTTON_VARIANTS,
  DEFAULT_FOCUS_RING,
  getVariantClasses,
} from '../../theme/index.js'
import { createFieldLayout } from '../../fields/fieldLayout.js'

export interface ButtonProps {
  text: string
  link: string
  variant: string
  size: SizeValue | null
  openInNewTab: string
  margin: PaddingValue | null
  customBackgroundColor: ColorValue | null
  customTextColor: ColorValue | null
  customBorder: BorderValue | null
  alignment: Alignment | null
  transform: TransformValue | null
  animation: AnimationValue | null
  customPadding: PaddingValue | null
}

const sizeStyles: Record<string, string> = {
  sm: 'h-8 px-3 text-sm',
  default: 'h-10 px-4',
  lg: 'h-12 px-8 text-lg',
}

const alignmentWrapperMap: Record<string, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
}

const defaultProps: ButtonProps = {
  text: 'Click Me',
  link: '',
  variant: 'default',
  size: null,
  openInNewTab: 'no',
  margin: null,
  customBackgroundColor: null,
  customTextColor: null,
  customBorder: null,
  alignment: null,
  transform: null,
  animation: null,
  customPadding: null,
}

export const ButtonConfig: ComponentConfig = {
  collectionBindings: buttonBindings,
  label: 'Button',
  fields: {
    _reset: createResetField({ defaultProps }),
    text: {
      type: 'text',
      label: 'Button Text',
    },
    link: {
      type: 'text',
      label: 'Link URL',
    },
    variant: buttonVariantField,
    size: createSizeField({ label: 'Size' }),
    openInNewTab: {
      type: 'radio',
      label: 'Open in New Tab',
      options: [
        { label: 'No', value: 'no' },
        { label: 'Yes', value: 'yes' },
      ],
    },
    customBackgroundColor: createColorPickerField({ label: 'Custom Background', showOpacity: true }),
    customTextColor: createColorPickerField({ label: 'Custom Text Color', showOpacity: true }),
    customBorder: createBorderField({ label: 'Custom Border' }),
    alignment: createAlignmentField({ label: 'Alignment' }),
    transform: createTransformField({ label: 'Transform' }),
    animation: createAnimationField({ label: 'Animation' }),
    // Spacing (grouped at bottom)
    margin: createMarginField({ label: 'Margin' }),
    customPadding: createPaddingField({ label: 'Padding' }),
  },
  renderFields: createFieldLayout({
    pinned: ['_reset'],
    tabs: [
      { label: 'General', fields: ['text', 'link', 'openInNewTab', 'variant', 'size'] },
      { label: 'Style', fields: ['customBackgroundColor', 'customTextColor', 'customBorder', 'transform', 'animation'] },
      { label: 'Layout', fields: ['alignment', 'margin', 'customPadding'] },
    ],
  }),
  defaultProps,
  render: ({ text, link, variant, size, openInNewTab, alignment, margin, customBackgroundColor, customTextColor, customBorder, transform, animation, customPadding }) => {
    // Determine if custom styles should override preset variant/size styles
    const hasCustomBackground = customBackgroundColor?.hex
    const hasCustomTextColor = customTextColor?.hex
    const hasCustomPadding = customPadding
    const hasCustomSize = size?.mode === 'custom'

    // Get variant classes from defaults (SSR-safe, no hooks)
    const variantClasses = getVariantClasses(DEFAULT_BUTTON_VARIANTS, variant, 'default')

    // Get size classes for preset modes, or empty for custom mode
    const sizeClasses = getSizeClasses(size, sizeStyles)

    // Build button classes - exclude variant/size classes if custom styles are set
    const buttonClasses = cn(
      'inline-flex items-center justify-center font-medium transition-colors',
      `focus:outline-none focus:ring-2 focus:ring-offset-2 ${DEFAULT_FOCUS_RING}`,
      'disabled:opacity-50 disabled:pointer-events-none',
      // Only apply variant styles if no custom background/text color
      !hasCustomBackground && !hasCustomTextColor && variantClasses,
      // Only apply background portion of variant if no custom background
      hasCustomBackground && !hasCustomTextColor && 'hover:opacity-90',
      // Only apply size classes if not using custom size or custom padding
      !hasCustomPadding && !hasCustomSize && sizeClasses,
      // Apply rounded-md unless custom border has radius
      !customBorder?.radius && 'rounded-md'
    )

    // Build inline styles for the button
    const buttonStyle: React.CSSProperties = {}

    // Apply custom background color
    if (hasCustomBackground) {
      buttonStyle.backgroundColor = colorValueToCSS(customBackgroundColor)
    }

    // Apply custom text color
    if (hasCustomTextColor) {
      buttonStyle.color = colorValueToCSS(customTextColor)
    }

    // Apply custom border
    const borderStyles = borderValueToCSS(customBorder)
    if (borderStyles) {
      Object.assign(buttonStyle, borderStyles)
    }

    // Apply custom size (only if mode is custom)
    const customSizeStyles = sizeValueToCSS(size)
    if (customSizeStyles) {
      Object.assign(buttonStyle, customSizeStyles)
    }

    // Apply custom padding (overrides size padding if set)
    const paddingCSS = paddingValueToCSS(customPadding)
    if (paddingCSS) {
      buttonStyle.padding = paddingCSS
    }

    // Apply transform
    const transformStyles = transformValueToCSS(transform)
    if (transformStyles) {
      Object.assign(buttonStyle, transformStyles)
    }

    const buttonElement = link ? (
      <a
        href={link}
        target={openInNewTab === 'yes' ? '_blank' : undefined}
        rel={openInNewTab === 'yes' ? 'noopener noreferrer' : undefined}
        className={buttonClasses}
        style={buttonStyle}
      >
        {text}
      </a>
    ) : (
      <button type="button" className={buttonClasses} style={buttonStyle}>
        {text}
      </button>
    )

    const wrapperStyle: React.CSSProperties = {}
    const marginCSS = marginValueToCSS(margin)
    if (marginCSS) {
      wrapperStyle.margin = marginCSS
    }

    // Get alignment value, defaulting to 'left'
    const alignmentValue = alignment ?? 'left'

    return (
      <AnimatedWrapper
        animation={animation}
        className={alignmentWrapperMap[alignmentValue] || alignmentWrapperMap.left}
        style={wrapperStyle}
      >
        {buttonElement}
      </AnimatedWrapper>
    )
  },
}
