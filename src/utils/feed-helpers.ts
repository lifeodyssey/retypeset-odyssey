import type { Language } from '../i18n/config'
import { toHreflang } from '../i18n/config'

export interface FeedPostLike {
  data: {
    published: Date | string
    updated?: Date | string
  }
}

function toTimestamp(value: Date | string | undefined): number | null {
  if (!value) {
    return null
  }
  const date = value instanceof Date ? value : new Date(value)
  const time = date.valueOf()
  return Number.isNaN(time) ? null : time
}

/**
 * Derive a deterministic feed-level `updated` timestamp from the newest
 * `post.data.updated ?? post.data.published` across all posts in the feed.
 * Falls back to `fallback()` (default `new Date()`) only when no valid post dates exist.
 */
export function getLatestFeedDate(
  posts: readonly FeedPostLike[],
  fallback: () => Date = () => new Date(),
): Date {
  let latestTime = -Infinity

  for (const post of posts) {
    const time = toTimestamp(post.data.updated) ?? toTimestamp(post.data.published)
    if (time !== null && time > latestTime) {
      latestTime = time
    }
  }

  return latestTime === -Infinity ? fallback() : new Date(latestTime)
}

/**
 * Inject (or replace) a canonical BCP-47 `xml:lang` attribute on the root
 * Atom `<feed>` element.
 */
export function injectAtomXmlLang(atomXml: string, lang: Language): string {
  const xmlLang = toHreflang(lang)
  return atomXml.replace(/<feed\b([^>]*)>/, (match, attrs: string) => {
    if (/\bxml:lang=/.test(attrs)) {
      return match.replace(/\bxml:lang=(?:"[^"]*"|'[^']*')/, `xml:lang="${xmlLang}"`)
    }
    return `<feed${attrs} xml:lang="${xmlLang}">`
  })
}
