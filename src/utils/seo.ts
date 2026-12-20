import type { Language } from '@/i18n/config'
import { base, defaultLocale } from '@/config'
import { getNextLangPath } from '@/i18n/path'

/**
 * Astro's `build.format: 'file'` exposes output filenames such as
 * `/index.html` and `/posts/example.html` through `Astro.url` while the
 * public site serves their clean-URL equivalents. SEO signals must point at
 * the final public URL, not at a filename that redirects there.
 */
export function getCanonicalPath(pathname: string): string {
  const withoutIndex = pathname.replace(/\/index\.html$/, '/')
  const withoutHtml = withoutIndex.replace(/\.html$/, '')

  return withoutHtml || '/'
}

export function getAlternatePath(
  pathname: string,
  currentLang: Language,
  targetLang: Language,
): string {
  return getNextLangPath(getCanonicalPath(pathname), currentLang, targetLang)
}

export function getDefaultAlternatePath(
  pathname: string,
  currentLang: Language,
  supportedLangs: Language[],
): string | undefined {
  if (!supportedLangs.includes(defaultLocale)) {
    return undefined
  }

  return getAlternatePath(pathname, currentLang, defaultLocale)
}

export function getSupportedLangsForPage(
  pageNumber: number,
  totalPagesByLang: ReadonlyMap<Language, number>,
  locales: readonly Language[],
): Language[] {
  return locales.filter(lang => (totalPagesByLang.get(lang) ?? 0) >= pageNumber)
}

export function getSiteRootPath(): string {
  return base || '/'
}

export interface BreadcrumbItem {
  name: string
  url: string
}

/**
 * Build a Schema.org BreadcrumbList JSON-LD node from an ordered list of
 * breadcrumb trail items (Home -> [Section] -> Current Page).
 */
export function buildBreadcrumbList(canonicalUrl: string, items: BreadcrumbItem[]) {
  return {
    '@type': 'BreadcrumbList',
    '@id': new URL('#breadcrumb', canonicalUrl).href,
    'itemListElement': items.map((item, index) => ({
      '@type': 'ListItem',
      'position': index + 1,
      'name': item.name,
      'item': item.url,
    })),
  }
}

/** Escape `<` so author-controlled titles cannot terminate the script tag. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}
