import { base, moreLocales } from '@/config'
import { getLangFromPath } from '@/i18n/lang'
import { getLocalizedPath } from '@/i18n/path'

function stripHtmlExtension(path: string): string {
  return path.endsWith('.html') ? path.slice(0, -'.html'.length) : path
}

// Determine if the path matches a specific page type
function matchPageType(path: string, prefix: string = '') {
  // Remove base path if configured
  const pathWithoutBase = base && path.startsWith(base)
    ? path.slice(base.length)
    : path

  // Remove leading and trailing slashes from the path
  const normalizedPath = stripHtmlExtension(pathWithoutBase.replace(/^\/|\/$/g, ''))

  // Homepage check: matches root path ('') or language code ('en')
  //
  // Astro 6 with `build.format: 'file'` + `trailingSlash: 'never'` writes
  // `dist/index.html` and reports `Astro.url.pathname === '/index.html'`
  // for the homepage (Astro 5 used '/'). Normalising past the `.html` strip
  // leaves us with 'index' or '<lang>/index' for the localised variants;
  // treat those as homepage too so excerpt rendering keeps working.
  if (prefix === '') {
    if (normalizedPath === '' || normalizedPath === 'index') {
      return true
    }

    const locales = moreLocales as readonly string[]
    if (locales.includes(normalizedPath)) {
      return true
    }
    if (locales.some(lang => normalizedPath === `${lang}/index`)) {
      return true
    }

    // Pagination pages: /2, /3 ... and /en/2, /ja/3 ... (excluding /404)
    if (normalizedPath !== '404' && /^\d+$/.test(normalizedPath)) {
      return true
    }

    return locales.some((lang) => {
      if (!normalizedPath.startsWith(`${lang}/`)) {
        return false
      }
      const rest = normalizedPath.slice(lang.length + 1)
      return rest !== '404' && /^\d+$/.test(rest)
    })
  }

  // Ensure strict segment boundary matching to prevent partial matches
  const startsWithSegment = (target: string, segment: string) =>
    target === segment || target.startsWith(`${segment}/`)

  // Match both default language paths and localized paths
  return startsWithSegment(normalizedPath, prefix)
    || moreLocales.some(lang => startsWithSegment(normalizedPath, `${lang}/${prefix}`))
}

export function isHomePage(path: string) {
  return matchPageType(path)
}

export function isPostPage(path: string) {
  return matchPageType(path, 'posts')
}

export function isNotePage(path: string) {
  return matchPageType(path, 'notes')
}

export function isJournalPage(path: string) {
  return matchPageType(path, 'journals')
}

export function isTagPage(path: string) {
  return matchPageType(path, 'tags')
}

export function isAboutPage(path: string) {
  return matchPageType(path, 'about')
}

export function isSearchPage(path: string) {
  return matchPageType(path, 'search')
}

export function is404Page(path: string) {
  return matchPageType(path, '404')
}

export function isPaginatedListPage(path: string) {
  const pathWithoutBase = base && path.startsWith(base)
    ? path.slice(base.length)
    : path
  const normalizedPath = stripHtmlExtension(pathWithoutBase.replace(/^\/|\/$/g, ''))

  if (/\/page\/\d+$/.test(normalizedPath)) {
    return true
  }

  if (/^\d+$/.test(normalizedPath)) {
    return true
  }

  return (moreLocales as readonly string[]).some((lang) => {
    return new RegExp(`^${lang}/\\d+$`).test(normalizedPath)
  })
}

/**
 * Individual tag / category archive pages (`/tags/<x>`, `/en/categories/<x>`),
 * excluding the `/tags` and `/categories` overview pages.
 */
export function isTaxonomyDetailPage(path: string) {
  const pathWithoutBase = base && path.startsWith(base)
    ? path.slice(base.length)
    : path
  const normalizedPath = stripHtmlExtension(pathWithoutBase.replace(/^\/|\/$/g, ''))
  const langPrefix = (moreLocales as readonly string[]).map(lang => `${lang}/`).join('|')
  return new RegExp(`^(?:${langPrefix})?(?:tags|categories)/.+`).test(normalizedPath)
}

/** Search, 404, paginated list and single tag / category pages should not be indexed. */
export function shouldNoindex(path: string) {
  return isSearchPage(path) || is404Page(path) || isPaginatedListPage(path) || isTaxonomyDetailPage(path)
}

export function isCategoryPage(path: string) {
  return matchPageType(path, 'categories')
}

export function isTimelinePage(path: string) {
  return matchPageType(path, 'timeline')
}

// Returns page context with language, page types and localization helper
export function getPageInfo(path: string) {
  const currentLang = getLangFromPath(path)
  const isHome = isHomePage(path)
  const isPost = isPostPage(path)
  const isNote = isNotePage(path)
  const isJournal = isJournalPage(path)
  const isTag = isTagPage(path)
  const isCategory = isCategoryPage(path)
  const isTimeline = isTimelinePage(path)
  const isAbout = isAboutPage(path)
  const isSearch = isSearchPage(path)

  return {
    currentLang,
    isHome,
    isPost,
    isNote,
    isJournal,
    isTag,
    isCategory,
    isTimeline,
    isAbout,
    isSearch,
    getLocalizedPath: (targetPath: string) =>
      getLocalizedPath(targetPath, currentLang),
  }
}
