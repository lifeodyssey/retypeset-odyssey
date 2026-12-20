import type { CollectionEntry } from 'astro:content'
import type { Language } from '@/i18n/config'
import type { LlmsPostSelection } from '@/utils/llms-helpers'
import { defaultLocale, themeConfig } from '@/config'
import { getPostPath } from '@/i18n/path'
import { getPosts, getPostSlug } from '@/utils/content'
import {
  getLanguageLabel,
  publicSiteUrl,
  sanitizeLlmsMarkdown,
  selectLlmsPosts,
} from '@/utils/llms-helpers'

export {
  getLanguageLabel,
  publicSiteUrl,
  sanitizeLlmsMarkdown,
  selectLlmsPosts,
}
export type { LlmsPostLike, LlmsPostSelection, SelectLlmsPostsOptions } from '@/utils/llms-helpers'

export interface GetLlmsPostsOptions {
  recentCount?: number
}

export async function getLlmsPostSections(
  lang: Language = defaultLocale,
  options: GetLlmsPostsOptions = {},
): Promise<LlmsPostSelection<CollectionEntry<'posts'>>> {
  const featuredSlugs = themeConfig.seo?.llms?.featured ?? []
  const recentCount = options.recentCount ?? themeConfig.seo?.llms?.recentCount ?? 10
  const posts = await getPosts(lang)

  return selectLlmsPosts(posts, {
    featuredSlugs,
    recentCount,
    getSlug: getPostSlug,
  })
}

export async function getLlmsPosts(
  lang: Language = defaultLocale,
  options: GetLlmsPostsOptions = {},
): Promise<CollectionEntry<'posts'>[]> {
  const { all } = await getLlmsPostSections(lang, options)
  return all
}

export function publicPostUrl(
  post: CollectionEntry<'posts'>,
  site: URL | string | undefined,
  lang: Language = defaultLocale,
): string {
  const path = getPostPath(getPostSlug(post), lang)
  return publicSiteUrl(path, site)
}
