import type { ComponentConfig } from '@puckeditor/core'
import type { EmailTextProps } from './EmailText.types.js'
import { colorValueToEmailCSS } from '../../../fields/shared.js'
import { tiptapHtmlToEmailHtml } from '../utils.js'
import { safeCssValue } from '../../../sanitize/values.js'

const defaultProps: EmailTextProps = {
  content: '<p>Enter your text here...</p>',
  fontSize: '16px',
  color: { hex: '#333333' },
  alignment: 'left',
  lineHeight: '1.5',
}

export const EmailTextConfig: ComponentConfig<EmailTextProps> = {
  label: 'Text',
  defaultProps,
  render: ({ content, fontSize: storedFontSize, color, alignment: storedAlignment, lineHeight: storedLineHeight }) => {
    const textColor = colorValueToEmailCSS(color) ?? '#333333'
    // Stored values: anything that isn't a plain CSS value falls back to the default
    const fontSize = safeCssValue(storedFontSize, defaultProps.fontSize)
    const lineHeight = safeCssValue(storedLineHeight, defaultProps.lineHeight)
    const alignment = safeCssValue(storedAlignment, defaultProps.alignment) as EmailTextProps['alignment']

    const htmlContent =
      typeof content === 'string'
        ? tiptapHtmlToEmailHtml(content, {
            fontSize,
            color: textColor,
            lineHeight,
          })
        : ''

    return (
      <div
        style={{
          fontSize,
          color: textColor,
          textAlign: alignment,
          lineHeight,
        }}
        dangerouslySetInnerHTML={{ __html: htmlContent }}
      />
    )
  },
}
