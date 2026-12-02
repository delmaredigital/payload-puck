// Payload's theme tokens follow the host document. The fallbacks keep these
// controls readable in standalone Puck, which may omit Payload's stylesheet.
export const overlayColors = {
  background: 'var(--theme-bg, #fff)',
  text: 'var(--theme-text, #2f2f2f)',
  mutedText: 'var(--theme-elevation-700, #4a4a4a)',
  inputBackground: 'var(--theme-input-bg, #fff)',
  border: 'var(--theme-elevation-300, #b5b5b5)',
  hover: 'var(--theme-elevation-100, #ebebeb)',
  selected: 'var(--theme-success-100, #daedf8)',
  accentText: 'var(--theme-success-700, #115879)',
  backdrop: 'var(--theme-overlay, rgba(0, 0, 0, 0.5))',
}
