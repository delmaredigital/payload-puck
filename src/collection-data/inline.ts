export interface InlineFormat {
  separator: string
  prefix: string
  suffix: string
}

export const inlineDefaults = { separator: ' · ', prefix: '', suffix: '' }

export function inlineFormat(props: Partial<InlineFormat>): InlineFormat {
  return {
    separator: typeof props.separator === 'string' ? props.separator : inlineDefaults.separator,
    prefix: typeof props.prefix === 'string' ? props.prefix : '',
    suffix: typeof props.suffix === 'string' ? props.suffix : '',
  }
}
