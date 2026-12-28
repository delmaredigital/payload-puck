/**
 * Locale Resolver — Determines the locale for a Payload operation.
 *
 * Payload stores nothing for a locale the site does not have: it answers 200 and
 * drops the localized text. So only configured locales leave this file.
 */
import type { Locale, Payload, PayloadHandler } from 'payload'
import { APIError } from 'payload'
import type { NextRequest } from 'next/server'

/** The site's locale with this code, or undefined. Also undefined without localization. */
export function configuredLocale(payload: Payload, locale: unknown): string | undefined {
  const { localization } = payload.config
  return localization && localization.locales.some(({ code }) => code === locale) ? (locale as string) : undefined
}

function requestedLocale(req: Parameters<PayloadHandler>[0], bodyLocale: unknown): string | undefined {
  const locale = bodyLocale || req.query?.locale || req.locale
  if (!locale) return undefined
  return typeof locale === 'object' ? (locale as Locale).code : String(locale)
}

/**
 * Resolves the locale to read in. An unknown one falls back to the default, as in
 * Payload's REST API, and `all` reads every language.
 *
 * Priority:
 *   1. `?locale=` query param (standard REST convention, already parsed by Payload)
 *   2. `req.locale` set by Payload's middleware (from admin UI context)
 */
export function resolveLocale(req: Parameters<PayloadHandler>[0]): string | undefined {
  const { localization } = req.payload.config
  if (!localization) return undefined
  const locale = requestedLocale(req, undefined)
  if (locale === 'all' || locale === '*') return 'all'
  return configuredLocale(req.payload, locale) ?? localization.defaultLocale
}

/**
 * Resolves the locale to write. Refuses a locale the site does not have: writing
 * the default language instead would replace its text with another language's.
 *
 * Priority: `bodyLocale` (from `_locale` in the request body, sent by PuckEditor),
 * then as in {@link resolveLocale}.
 */
export function resolveWriteLocale(req: Parameters<PayloadHandler>[0], bodyLocale?: unknown): string | undefined {
  const { localization } = req.payload.config
  if (!localization) return undefined
  const locale = requestedLocale(req, bodyLocale)
  if (!locale) return localization.defaultLocale
  const known = configuredLocale(req.payload, locale)
  if (!known) {
    const codes = localization.locales.map(({ code }) => code).join(', ')
    throw new APIError(`This site has no language "${locale}". Its languages are: ${codes}.`, 400, undefined, true)
  }
  return known
}

/**
 * Resolves the locale from a Next.js API route request.
 *
 * Priority:
 *   1. Explicit `bodyLocale` (from `_locale` in the request body)
 *   2. `?locale=` query param
 *
 * An unknown locale is ignored, so the default language is used: the route
 * factories ignored the parameter up to 0.14.0, and clients may still send one.
 */
export function resolveLocaleFromNextRequest(
  payload: Payload,
  req: NextRequest,
  bodyLocale?: string,
): string | undefined {
  return configuredLocale(payload, bodyLocale || req.nextUrl.searchParams.get('locale') || undefined)
}
