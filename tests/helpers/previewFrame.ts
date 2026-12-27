import { act } from 'react'

/** The document Preview shows the page in; an empty one while it shows none. */
export const previewPage = (): Document =>
  document.querySelector<HTMLIFrameElement>('iframe[title="Page preview"]')?.contentDocument
  ?? document.implementation.createHTMLDocument()

/** Lets the frame load, and React render the page into it. */
export const frameLoaded = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 50))
})
