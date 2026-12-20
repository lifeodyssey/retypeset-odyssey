import type { APIRoute } from 'astro'
import type { Language } from '@/i18n/config'
import { allLocales, defaultLocale, themeConfig } from '@/config'
import { getLangRouteParam } from '@/i18n/lang'
import { getLocalizedPath } from '@/i18n/path'
import { ui } from '@/i18n/ui'
import {
  getLlmsPosts,
  publicPostUrl,
  publicSiteUrl,
  sanitizeLlmsMarkdown,
} from '@/utils/llms'

export function getStaticPaths() {
  return allLocales.map(lang => ({
    params: { lang: getLangRouteParam(lang) },
  }))
}

// `/[...lang]/llms-full.txt` — companion to `/[...lang]/llms.txt` with
// sanitized Markdown bodies inlined for featured and recent posts.
export const GET: APIRoute = async ({ params, site }) => {
  const lang = (params?.lang as Language | undefined) ?? defaultLocale
  const { title, description, i18nTitle, author } = themeConfig.site
  const currentUI = ui[lang] ?? ui[defaultLocale]

  const siteTitle = i18nTitle && currentUI?.title ? currentUI.title : title
  const siteDescription = i18nTitle && currentUI?.description ? currentUI.description : description
  const indexUrl = publicSiteUrl(getLocalizedPath('/llms.txt', lang), site)
  const posts = await getLlmsPosts(lang)

  const metaLines = [
    author ? `Author: ${author}.` : null,
    `Language: ${lang}.`,
    `Index: ${indexUrl}`,
  ].filter((line): line is string => line !== null)

  const head = [
    `# ${siteTitle}`,
    ...(siteDescription ? ['', `> ${siteDescription}`] : []),
    ...(metaLines.length ? ['', ...metaLines] : []),
    '',
  ]

  const body = posts.map((post) => {
    const href = publicPostUrl(post, site, lang)
    const published = post.data.published?.toISOString().slice(0, 10)
    const meta = [
      `URL: ${href}`,
      published ? `Published: ${published}` : null,
      post.data.tags?.length ? `Tags: ${post.data.tags.join(', ')}` : null,
    ].filter((line): line is string => line !== null)
    const content = sanitizeLlmsMarkdown(post.body ?? '')

    return [
      '---',
      '',
      `## ${post.data.title}`,
      '',
      ...meta,
      ...(content ? ['', content] : []),
      '',
    ].join('\n')
  })

  return new Response([...head, ...body].join('\n'), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  })
}
