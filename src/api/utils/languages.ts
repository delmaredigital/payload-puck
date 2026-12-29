/** What the editor says about each language of a page. */

import type { Data } from '@puckeditor/core'
import type { CollectionSlug, FlattenedField, PayloadRequest, SanitizedLocalizationConfig } from 'payload'
import { isDataEqual } from '../../editor/utils/isDataEqual.js'
import type { LanguageReport, LanguageState, NewBlocks, PageLanguage } from '../../types/languages.js'
import { findNewBlocks } from '../../utils/newBlocks.js'
import { mayBePublished, publishedLanguages, readAllLanguages, type TransactionAccess } from './liveDocument.js'

type Doc = Record<string, unknown>

const isRecord = (value: unknown): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value)

/** About the document, not about what it says. Payload 4 adds who made and changed it. */
const BOOKKEEPING = new Set(['id', '_status', 'createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy'])

const isGroup = (field: FlattenedField): field is FlattenedField & { flattenedFields: FlattenedField[] } =>
  field.type === 'group' || field.type === 'tab'

function hasTexts(fields: FlattenedField[]): boolean {
  return fields.some((field) => !BOOKKEEPING.has(field.name) && (field.localized || ('flattenedFields' in field && hasTexts(field.flattenedFields as FlattenedField[]))
    || ('blocks' in field && field.blocks.some((block) => typeof block === 'object' && hasTexts(block.flattenedFields)))))
}

/**
 * What a document with every language in it says in one of them. A list with texts inside
 * is kept whole, so a change to it counts for every language.
 */
function inOneLanguage(fields: FlattenedField[], doc: Doc, code: string): Doc {
  return Object.fromEntries(fields.filter((field) => !BOOKKEEPING.has(field.name) && field.type !== 'join').map((field) => {
    const value = doc[field.name]
    if (field.localized) return [field.name, (isRecord(value) ? value[code] : undefined) ?? null]
    if (isGroup(field)) return [field.name, inOneLanguage(field.flattenedFields, isRecord(value) ? value : {}, code)]
    return [field.name, value ?? null]
  }))
}

/** Where Payload looks for the text of a language that has none: its own fallback, or else the default language. */
function fallbacksOf(localization: SanitizedLocalizationConfig, code: string): string[] {
  return localization.fallback ? originalsOf(localization, code) : []
}

function originalsOf(localization: SanitizedLocalizationConfig, code: string): string[] {
  return [localization.locales.find((locale) => locale.code === code)?.fallbackLocale ?? localization.defaultLocale].flat()
}

/** The languages the site offers this user. */
const availableLocales = async (req: PayloadRequest, localization: SanitizedLocalizationConfig) =>
  (await localization.filterAvailableLocales?.({ locales: localization.locales, req })) ?? localization.locales

/**
 * The blocks each language lacks that the one it is translated from has, both as in the
 * newest draft. That is the language it falls back to, also where the site turned showing
 * the fallback off. The default language is the original, and lacks nothing.
 */
async function newBlocksOf(req: PayloadRequest, localization: SanitizedLocalizationConfig, newest: Doc) {
  const content = isRecord(newest.puckData) ? newest.puckData as Record<string, Partial<Data> | null | undefined> : {}
  const result: Record<string, { from: string; blocks: NewBlocks[] }> = {}
  const offered = (await availableLocales(req, localization)).map(({ code }) => code)
  for (const code of offered) {
    if (code === localization.defaultLocale || !content[code]) continue
    const from = originalsOf(localization, code).find((other) => other !== code && content[other])
    if (!from || !offered.includes(from)) continue
    const blocks = findNewBlocks(content[from], content[code])
    if (blocks.length) result[code] = { from, blocks }
  }
  return result
}

/**
 * The state of the page in each language, as far as this user may read it, and whose content
 * the language `editing` shows. Undefined if there is nothing to tell apart: one language, or
 * a collection without localized fields.
 *
 * Payload 4 keeps a status per language. Payload 3 has one for the page, so there a
 * language is public if the live page has content in it.
 *
 * The status alone never says that a language has changes. Payload 3 has none for it, and
 * Payload 4 (seen in beta 15) makes every language a draft when someone else than the last
 * editor saves one, so what the newest draft says is compared too.
 */
export async function languageReport(req: PayloadRequest, collection: string, id: string | number, editing: string | undefined): Promise<LanguageReport | undefined> {
  const { localization } = req.payload.config
  const config = req.payload.collections?.[collection as CollectionSlug]?.config
  const fields = config?.flattenedFields
  if (!localization || localization.locales.length < 2 || !fields || !hasTexts(fields)) return undefined

  const access = (() => ({ req, overrideAccess: false })) as unknown as TransactionAccess
  try {
    const target = { collection, id, disableErrors: true }
    const live = await readAllLanguages(req.payload, access, { ...target, draft: false })
    const newest = await readAllLanguages(req.payload, access, { ...target, draft: true })
    if (!newest) return undefined

    const ownContent = Boolean(fields.find(({ name }) => name === 'puckData')?.localized)
    const hasContent = (doc: Doc | null, code: string) => !ownContent || (isRecord(doc?.puckData) && Boolean(doc.puckData[code]))
    const isPublic = (code: string) => {
      if (!live) return false
      if (isRecord(live._status)) return publishedLanguages(live).includes(code)
      return (!config.versions?.drafts || live._status === 'published') && hasContent(live, code)
    }
    const hasChanges = (code: string) => {
      const isDraft = isRecord(newest._status) ? !publishedLanguages(newest).includes(code) : newest._status === 'draft'
      return isDraft && !isDataEqual(inOneLanguage(fields, live!, code), inOneLanguage(fields, newest, code))
    }
    const stateOf = (code: string): LanguageState => {
      if (!hasContent(newest, code) && !hasContent(live, code)) return 'empty'
      if (!isPublic(code)) return 'draft'
      return hasChanges(code) ? 'changed' : 'published'
    }
    const added = ownContent ? await newBlocksOf(req, localization, newest) : {}
    const missing = Object.entries(added).map(([code, { from, blocks }]) => [code, { from, count: blocks.reduce((count, place) => count + place.blocks.length, 0) }] as const)
    return {
      states: Object.fromEntries(localization.locales.map(({ code }) => [code, stateOf(code)])),
      contentFrom: editing && !hasContent(newest, editing) ? fallbacksOf(localization, editing).find((code) => hasContent(newest, code)) : undefined,
      isPublic: Boolean(live && config.versions?.drafts) && mayBePublished(live),
      missing: missing.length ? Object.fromEntries(missing) : undefined,
      newBlocks: editing ? added[editing]?.blocks : undefined,
    }
  } catch (error) {
    // Only what the header says depends on this, never whether a page is saved
    console.error('[payload-puck] Could not look up the languages of the page:', error)
    return undefined
  }
}

/** The languages this user may choose, for the menu in the header. */
export async function pageLanguages(req: PayloadRequest, report: LanguageReport | undefined): Promise<PageLanguage[] | undefined> {
  const { localization } = req.payload.config
  if (!localization || !report) return undefined
  const own = req.i18n?.language
  return (await availableLocales(req, localization)).map(({ code, label }) => {
    const labels = isRecord(label) ? label : undefined
    const name = labels ? (own && labels[own]) || labels[code] || Object.values(labels)[0] : label
    return { code, label: typeof name === 'string' && name ? name : code, state: report.states[code] ?? 'draft', missing: report.missing?.[code] }
  })
}
