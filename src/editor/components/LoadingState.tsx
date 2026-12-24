'use client'

export interface LoadingStateProps {
  /**
   * Message to show in the empty canvas. Without one, only the outline of the
   * editor shows.
   */
  message?: string
}

/*
 * The editor's own shape: header, rail, blocks, canvas and fields, with Puck's
 * sizes, so nothing jumps when the editor takes over. In plain CSS, because
 * Payload's admin has no Tailwind. Light in both themes, like the editor.
 */
const CSS = `
.ppl{box-sizing:border-box;display:grid;height:100dvh;overflow:hidden;background:#fafafa;color:#4a4a4a;color-scheme:light;font-size:14px;grid-template:"header" 65px "canvas" 1fr "rail" 71px / 1fr}
.ppl *{box-sizing:border-box}
.ppl-header{grid-area:header;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:0 16px;background:#fff;border-bottom:1px solid #dcdcdc}
.ppl-rail{grid-area:rail;border-top:1px solid #dcdcdc}
.ppl-panel{display:none;flex-direction:column;gap:12px;padding:32px 16px;overflow:hidden}
.ppl-blocks{grid-area:blocks}
.ppl-fields{grid-area:fields;background:#fff;border-left:1px solid #dcdcdc}
.ppl-canvas{grid-area:canvas;padding:56px 24px 24px;background:#f5f5f5;border-left:1px solid #dcdcdc}
.ppl-page{display:flex;align-items:center;justify-content:center;height:100%;background:#fff;border:1px solid #ebebeb}
.ppl-bar{height:14px;border-radius:4px;background:#ebebeb}
.ppl-title{width:180px}
.ppl-button{width:88px;height:34px;border-radius:6px}
.ppl-label{width:40%;margin-top:12px}
.ppl-box{flex-shrink:0;height:54px;background:#fff;border:1px solid #dcdcdc;border-radius:4px}
.ppl-input{height:40px}
@media (min-width:638px){.ppl{grid-template:"header header header header" 67px "rail blocks canvas fields" 1fr / 68px minmax(186px,250px) 1fr minmax(186px,250px)}.ppl-rail{border-top:0;border-right:1px solid #dcdcdc}.ppl-panel{display:flex}}
@media (min-width:990px){.ppl{grid-template-columns:68px 256px 1fr 256px}}
@media (min-width:1198px){.ppl{grid-template-columns:68px 274px 1fr 274px}}
@media (min-width:1398px){.ppl{grid-template-columns:68px 290px 1fr 290px}}
@media (min-width:1598px){.ppl{grid-template-columns:68px 320px 1fr 320px}}
`

const times = (count: number) => Array.from({ length: count }, (_, index) => index)

/**
 * The outline of the editor, shown while it is being loaded
 *
 * Used as the fallback for dynamic import with ssr: false
 */
export function LoadingState({ message }: LoadingStateProps) {
  return (
    <div className="ppl" role="status" aria-label={message ?? 'Loading editor'}>
      <style>{CSS}</style>
      <div className="ppl-header">
        <div className="ppl-bar ppl-title" />
        <div className="ppl-bar ppl-button" />
      </div>
      <div className="ppl-rail" />
      <div className="ppl-panel ppl-blocks">
        {times(10).map((index) => <div key={index} className="ppl-box" />)}
      </div>
      <div className="ppl-canvas">
        <div className="ppl-page">{message}</div>
      </div>
      <div className="ppl-panel ppl-fields">
        {times(6).map((index) => [
          <div key={`label-${index}`} className="ppl-bar ppl-label" />,
          <div key={index} className="ppl-box ppl-input" />,
        ])}
      </div>
    </div>
  )
}
