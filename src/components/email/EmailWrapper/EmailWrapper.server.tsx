import type { ComponentConfig } from '@puckeditor/core'
import { TABLE_ATTRS, FULL_WIDTH_TABLE_STYLE, vmlBackgroundOpen, vmlBackgroundClose } from '../utils.js'
import { colorValueToEmailCSS } from '../../../fields/shared.js'

const defaultProps = {
  content: [],
  backgroundColor: { hex: '#ffffff' },
  backgroundImage: '',
  maxWidth: 600,
}

export const EmailWrapperConfig: ComponentConfig = {
  label: 'Wrapper',
  fields: {
    content: { type: 'slot' },
  },
  defaultProps,
  render: ({ content: Content, backgroundColor, backgroundImage, maxWidth }) => {
    const bgColor = colorValueToEmailCSS(backgroundColor) ?? '#ffffff'
    const ContentSlot = Content as any

    const tdStyle: React.CSSProperties = {
      backgroundColor: bgColor,
    }

    // Empty unless the stored value is an http(s) or relative image URL
    const vmlOpen = backgroundImage ? vmlBackgroundOpen({ width: maxWidth ?? 600, src: backgroundImage }) : ''

    if (vmlOpen) {
      // Percent-encode what could end the url() early
      const cssUrl = String(backgroundImage).trim().replace(/[()'"\\\s]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
      tdStyle.backgroundImage = `url(${cssUrl})`
      tdStyle.backgroundSize = 'cover'
      tdStyle.backgroundPosition = 'center'
    }

    // VML markup for Outlook is raw HTML; vmlBackgroundOpen validates and
    // escapes the stored image URL
    return (
      <table {...TABLE_ATTRS} style={FULL_WIDTH_TABLE_STYLE}>
        <tbody>
          <tr>
            <td style={tdStyle}>
              {vmlOpen && (
                <div dangerouslySetInnerHTML={{ __html: vmlOpen }} />
              )}
              <ContentSlot />
              {vmlOpen && (
                <div dangerouslySetInnerHTML={{ __html: vmlBackgroundClose() }} />
              )}
            </td>
          </tr>
        </tbody>
      </table>
    )
  },
}
