'use client'

import { useEffect } from 'react'

export function EditorDocumentTitle({ pageTitle }: { pageTitle: string }) {
  useEffect(() => {
    const previousTitle = document.title
    const title = `${pageTitle} · Edit page`
    document.title = title

    return () => {
      // Next may already have set the destination title during navigation.
      if (document.title === title) document.title = previousTitle
    }
  }, [pageTitle])

  return null
}
