import type { ComponentConfig } from '@puckeditor/core'
import type { EmailImageProps } from './EmailImage.types.js'
import { EmailImageConfig } from './EmailImage.server.js'
import { TABLE_ATTRS } from '../utils.js'
import { createMediaField } from '../../../fields/MediaField.js'

export const EmailImageEditorConfig: ComponentConfig<EmailImageProps> = {
  ...EmailImageConfig,
  // The hint is only for the canvas: Preview and sent emails show nothing
  render: (props) => {
    if (props.image?.url || !props.puck?.isEditing) return EmailImageConfig.render(props)
    const { alignment } = props
    return (
      <table {...TABLE_ATTRS} style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          <tr>
            <td
              align={alignment}
              style={{
                padding: '20px',
                textAlign: alignment,
                color: '#999999',
                fontSize: '14px',
              }}
            >
              No image selected
            </td>
          </tr>
        </tbody>
      </table>
    )
  },
  fields: {
    image: createMediaField({ label: 'Image' }),
    alt: { type: 'text', label: 'Alt Text' },
    width: {
      type: 'number',
      label: 'Width (px)',
      min: 50,
      max: 900,
    },
    height: {
      type: 'number',
      label: 'Height (px, optional)',
    },
    alignment: {
      type: 'radio',
      label: 'Alignment',
      options: [
        { label: 'Left', value: 'left' },
        { label: 'Center', value: 'center' },
        { label: 'Right', value: 'right' },
      ],
    },
    link: { type: 'text', label: 'Link URL' },
  },
}
