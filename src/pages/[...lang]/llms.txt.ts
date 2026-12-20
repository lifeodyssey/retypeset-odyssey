import type { APIRoute } from 'astro'
import type { CollectionEntry } from 'astro:content'
import type { Language } from '@/i18n/config'
import { allLocales, base, defaultLocale, moreLocales, themeConfig } from '@/config'
import { getLangRouteParam } from '@/i18n/lang'
import { getLocalizedPath } from '@/i18n/path'
import { ui } from '@/i18n/ui'
import { withBase } from '@/utils/base'
import { getPostDescription } from '@/utils/description'
import {
  getLanguageLabel,
  getLlmsPostSections,
  publicPostUrl,
  publicSiteUrl,
} from '@/utils/llms'

export function getStaticPaths() {
  return allLocales.map(lang => ({
    params: { lang: getLangRouteParam(lang) },
  }))
}

function formatPostItem(
  post: CollectionEntry<'posts'>,
  site: URL | string | undefined,
  lang: Language,
): string {
  const href = publicPostUrl(post, site, lang)
  const desc = getPostDescription(post, 'meta').replace(/\s+/g, ' ').trim()
  return `- [${post.data.title}](${href})${desc ? `: ${desc}` : ''}`
}

// `/[...lang]/llms.txt` — llmstxt.org index.
// Root `/llms.txt` acts as a trilingual hub; localized routes (`/en/llms.txt`,
// `/ja/llms.txt`) list only that locale's metadata, feeds, and posts.
export const GET: APIRoute = async ({ params, site }) => {
  const lang = (params?.lang as Language | undefined) ?? defaultLocale
  const isRoot = !params?.lang
  const { title, description, i18nTitle, author } = themeConfig.site
  const currentUI = ui[lang] ?? ui[defaultLocale]

  const siteTitle = i18nTitle && currentUI?.title ? currentUI.title : title
  const siteDescription = i18nTitle && currentUI?.description ? currentUI.description : description

  const fullTextUrl = publicSiteUrl(getLocalizedPath('/llms-full.txt', lang), site)
  const aboutUrl = publicSiteUrl(getLocalizedPath('/about', lang), site)
  const rssUrl = publicSiteUrl(getLocalizedPath('/rss.xml', lang), site)
  const atomUrl = publicSiteUrl(getLocalizedPath('/atom.xml', lang), site)
  const sitemapUrl = publicSiteUrl(withBase('/sitemap-index.xml', base), site)
  const rootLlmsUrl = publicSiteUrl(withBase('/llms.txt', base), site)

  const { featured, recent } = await getLlmsPostSections(lang)

  const metaLines = [
    author ? `Author: ${author}.` : null,
    isRoot ? `Languages: ${allLocales.join(', ')}.` : `Language: ${lang}.`,
    `Full text for LLMs: ${fullTextUrl}`,
  ].filter((line): line is string => line !== null)

  const resourceLines = [
    `- [About](${aboutUrl}): About the author and this blog`,
    `- [RSS Feed](${rssUrl}): Chronological RSS feed`,
    `- [Atom Feed](${atomUrl}): Chronological Atom feed`,
    `- [Sitemap](${sitemapUrl}): Full sitemap index`,
    `- [Full Text Index](${fullTextUrl}): Full Markdown content of featured and recent posts`,
    ...(!isRoot ? [`- [All Languages Hub](${rootLlmsUrl}): Root multilingual index`] : []),
  ]

  const lines: string[] = [
    `# ${siteTitle}`,
    ...(siteDescription ? ['', `> ${siteDescription}`] : []),
    ...(metaLines.length ? ['', ...metaLines] : []),
    '',
    '## Site & Resources',
    '',
    ...resourceLines,
  ]

  if (isRoot && moreLocales.length > 0) {
    lines.push('', '## Localized Indexes', '')
    for (const locale of moreLocales) {
      const label = getLanguageLabel(locale)
      const localeIndexUrl = publicSiteUrl(getLocalizedPath('/llms.txt', locale), site)
      const localeFullUrl = publicSiteUrl(getLocalizedPath('/llms-full.txt', locale), site)
      lines.push(`- [${label} (${locale})](${localeIndexUrl}): ${label} index (full text: ${localeFullUrl})`)
    }
  }

  if (featured.length > 0) {
    lines.push(
      '',
      '## Featured',
      '',
      ...featured.map(post => formatPostItem(post, site, lang)),
    )
  }

  if (recent.length > 0) {
    lines.push(
      '',
      featured.length > 0 ? '## Recent Posts' : '## Posts',
      '',
      ...recent.map(post => formatPostItem(post, site, lang)),
    )
  }

  if (isRoot && moreLocales.length > 0) {
    for (const locale of moreLocales) {
      const { all: localePosts } = await getLlmsPostSections(locale)
      if (localePosts.length === 0) {
        continue
      }
      const label = getLanguageLabel(locale)
      lines.push(
        '',
        `## ${label} (Featured & Recent)`,
        '',
        ...localePosts.map(post => formatPostItem(post, site, locale)),
      )
    }
  }

  lines.push('')

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  })
}
