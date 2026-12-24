/**
 * Grid Component - Puck Configuration
 *
 * CSS Grid layout following official Puck demo patterns.
 * Responsive: stacks on mobile (flex column), grid on desktop (md+).
 * Uses Tailwind classes for layout, inline styles for dynamic user values.
 *
 * Supports both preset options and advanced custom styling:
 * - Background: unified BackgroundField (solid, gradient, or image)
 * - Advanced: customPadding, customWidth, border
 *
 * Responsive Controls:
 * - gap: Different gap at different breakpoints
 * - visibility: Show/hide at different breakpoints
 */

import { useId } from 'react'
import type { ComponentConfig } from '@puckeditor/core'
import {
  dimensionsValueToCSS,
  marginValueToCSS,
  paddingValueToCSS,
  borderValueToCSS,
  backgroundValueToCSS,
  responsiveValueToCSS,
  visibilityValueToCSS,
  isResponsiveValue,
  type PaddingValue,
  type BorderValue,
  type DimensionsValue,
  type BackgroundValue,
  type AnimationValue,
  type ResponsiveValue,
  type VisibilityValue,
} from '../../fields/shared.js'
import { AnimatedWrapper } from '../AnimatedWrapper.js'
import { CELL_CLASS, cardWidthStyle } from './cardWidth.js'
import { createPaddingField } from '../../fields/PaddingField.js'
import { createBorderField } from '../../fields/BorderField.js'
import { createDimensionsField } from '../../fields/DimensionsField.js'
import { createMarginField } from '../../fields/MarginField.js'
import { createResetField } from '../../fields/ResetField.js'
import { createBackgroundField } from '../../fields/BackgroundField.js'
import { createAnimationField } from '../../fields/AnimationField.js'
import { createResponsiveField } from '../../fields/ResponsiveField.js'
import { createResponsiveVisibilityField } from '../../fields/ResponsiveVisibilityField.js'
import { createFieldLayout } from '../../fields/fieldLayout.js'
import { hideUnusedVisibility } from '../../fields/unusedVisibility.js'
import { safeElementName, SEMANTIC_ELEMENTS } from '../../sanitize/values.js'

// Default values for responsive fields
const DEFAULT_PADDING: PaddingValue = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  unit: 'px',
  linked: true,
}

const DEFAULT_DIMENSIONS: DimensionsValue = {
  mode: 'full',
  alignment: 'center',
  maxWidth: { value: 100, unit: '%', enabled: true },
}

export type GridSemanticElement = 'div' | 'ul' | 'ol'

export interface GridProps {
  content: unknown
  semanticElement: GridSemanticElement
  numColumns: number
  gap: number
  // Background
  background: BackgroundValue | null
  // Advanced custom options
  customPadding: ResponsiveValue<PaddingValue> | PaddingValue | null
  dimensions: ResponsiveValue<DimensionsValue> | DimensionsValue | null
  border: BorderValue | null
  margin: ResponsiveValue<PaddingValue> | PaddingValue | null
  animation: AnimationValue | null
  // Responsive visibility
  visibility: VisibilityValue | null
}

const defaultProps: GridProps = {
  content: [],
  semanticElement: 'div',
  numColumns: 3,
  gap: 24,
  background: null,
  customPadding: null,
  dimensions: null,
  border: null,
  margin: null,
  animation: null,
  visibility: null,
}

export const GridConfig: ComponentConfig = {
  label: 'Grid',
  fields: {
    _reset: createResetField({ defaultProps }),
    content: {
      type: 'slot',
      disallow: ['Section'],
    },
    // Responsive visibility control
    visibility: createResponsiveVisibilityField({ label: 'Visible at these widths' }),
    // Semantic element selection
    semanticElement: {
      type: 'select',
      label: 'HTML Element',
      options: [
        { label: 'Div', value: 'div' },
        { label: 'Unordered List', value: 'ul' },
        { label: 'Ordered List', value: 'ol' },
      ],
    },
    numColumns: {
      type: 'number',
      label: 'Number of Columns',
      min: 1,
      max: 12,
    },
    gap: {
      type: 'number',
      label: 'Gap (px)',
      min: 0,
    },
    // Background
    background: createBackgroundField({ label: 'Background' }),
    // Advanced custom options
    border: createBorderField({ label: 'Border' }),
    // Responsive dimensions
    dimensions: createResponsiveField({
      label: 'Dimensions (Responsive)',
      innerField: (config) => createDimensionsField(config),
      defaultValue: DEFAULT_DIMENSIONS,
    }),
    animation: createAnimationField({ label: 'Animation' }),
    // Spacing (grouped at bottom) - Responsive
    margin: createResponsiveField({
      label: 'Margin (Responsive)',
      innerField: (config) => createMarginField(config),
      defaultValue: DEFAULT_PADDING,
    }),
    customPadding: createResponsiveField({
      label: 'Padding (Responsive)',
      innerField: (config) => createPaddingField(config),
      defaultValue: DEFAULT_PADDING,
    }),
  },
  resolveFields: hideUnusedVisibility,
  renderFields: createFieldLayout({
    tabs: [
      { label: 'General', fields: ['semanticElement', 'numColumns', 'gap'] },
      { label: 'Style', fields: ['background', 'border', 'animation'] },
      { label: 'Layout', fields: ['visibility', 'dimensions', 'margin', 'customPadding'] },
    ],
    end: ['_reset'],
  }),
  defaultProps,
  render: ({
    content: Content,
    semanticElement = 'div',
    numColumns,
    gap,
    background,
    customPadding,
    dimensions,
    border,
    margin,
    animation,
    visibility,
  }) => {
    // Dynamic element based on semanticElement prop
    // The tag comes from stored data: only a known layout element
    const Wrapper = safeElementName(semanticElement, SEMANTIC_ELEMENTS, 'div') as React.ElementType

    // Generate unique IDs for CSS targeting
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const uniqueId = useId().replace(/:/g, '')
    const wrapperClass = `puck-grid-${uniqueId}`
    const contentClass = `puck-grid-content-${uniqueId}`

    // Collect all media query CSS
    const mediaQueries: string[] = []

    // Generate styles from BackgroundValue
    const backgroundStyles = backgroundValueToCSS(background)

    // Build wrapper styles
    const wrapperStyles: React.CSSProperties = {
      ...backgroundStyles,
    }

    // Add padding with responsive support
    const paddingResult = responsiveValueToCSS(
      customPadding,
      (v) => ({ padding: paddingValueToCSS(v) }),
      wrapperClass
    )
    Object.assign(wrapperStyles, paddingResult.baseStyles)
    if (paddingResult.mediaQueryCSS) {
      mediaQueries.push(paddingResult.mediaQueryCSS)
    }

    // Add border if set
    const borderStyles = borderValueToCSS(border)
    if (borderStyles) {
      Object.assign(wrapperStyles, borderStyles)
    }

    // Add margin with responsive support
    const marginResult = responsiveValueToCSS(
      margin,
      (v) => ({ margin: marginValueToCSS(v) }),
      wrapperClass
    )
    Object.assign(wrapperStyles, marginResult.baseStyles)
    if (marginResult.mediaQueryCSS) {
      mediaQueries.push(marginResult.mediaQueryCSS)
    }

    // Use dimensions with responsive support
    const dimensionsResult = responsiveValueToCSS(
      dimensions,
      dimensionsValueToCSS,
      contentClass
    )

    // Visibility media queries
    const visibilityCSS = visibilityValueToCSS(visibility, wrapperClass)
    if (visibilityCSS) {
      mediaQueries.push(visibilityCSS)
    }

    if (dimensionsResult.mediaQueryCSS) {
      mediaQueries.push(dimensionsResult.mediaQueryCSS)
    }

    // Self-contained CSS grid — does NOT depend on the consumer's Tailwind
    // generating utility classes. Single column on mobile (children stacked);
    // switches to the multi-column track at >=768px via the scoped media query.
    // grid-template-columns is dynamic, so drive the column count from a CSS var.
    // NOTE: grid-template-columns must NOT be set inline — an inline style would
    // outrank the @media rule below (inline beats stylesheet, media queries
    // included), pinning the layout to one column. Both the mobile base and the
    // responsive override live in the scoped <style> so the media query can win.
    const gridStyles: React.CSSProperties = {
      display: 'grid',
      gap,
      ...dimensionsResult.baseStyles,
      '--grid-cols': numColumns,
    } as React.CSSProperties

    // Combine all media queries
    const allMediaQueryCSS = mediaQueries.join('\n')

    return (
      <AnimatedWrapper animation={animation}>
        <style {...cardWidthStyle} />
        {allMediaQueryCSS && <style>{allMediaQueryCSS}</style>}
        <Wrapper className={wrapperClass} style={wrapperStyles}>
          <Content
            className={`${contentClass} ${CELL_CLASS}`}
            style={gridStyles}
          />
          <style>{`
            .${contentClass} { grid-template-columns: 1fr; }
            @media (min-width: 768px) {
              .${contentClass} {
                grid-template-columns: repeat(var(--grid-cols), 1fr);
              }
            }
          `}</style>
        </Wrapper>
      </AnimatedWrapper>
    )
  },
}
