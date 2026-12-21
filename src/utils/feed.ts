import type { APIContext, ImageMetadata } from 'astro'
import type { Language } from '@/i18n/config'
import { getImage } from 'astro:assets'
import { Feed } from 'feed'
import { parse } from 'node-html-parser'
import { base, defaultLocale, themeConfig } from '@/config'
import { getPostPath } from '@/i18n/path'
import { ui } from '@/i18n/ui'
import { memoize } from '@/utils/cache'
import { getPosts, getPostSlug } from '@/utils/content'
import { getPostDescription } from '@/utils/description'
import { getLatestFeedDate, injectAtomXmlLang } from '@/utils/feed-helpers'
import {
  escapeFeedHtmlText,
  normalizeAtomEntryTitles,
  renderFeedMarkdown,
  sanitizeFeedHtml,
  sanitizeFeedPlainTitle,
} from '@/utils/feed-markdown'

const { title, description, i18nTitle, url, author } = themeConfig.site
const { follow } = themeConfig.seo ?? {}

// >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
// Dynamically import all images from /content/posts
const imagesGlob = import.meta.glob<{ default: ImageMetadata }>(
  '/content/posts/**/*.{jpeg,jpg,png,gif,webp}',
)

/**
 * Converts relative image paths to absolute URLs
 *
 * @param srcPath - Relative image path from markdown content
 * @param baseUrl - Site base URL
 * @returns Optimized image URL or null if processing fails
 */
async function _getAbsoluteImageUrl(srcPath: string, baseUrl: string) {
  // Remove relative path prefixes (../ and ./) from image source path
  const prefixRemoved = srcPath.replace(/^(?:\.\.\/)+|^\.\//, '')
  const absolutePath = `/content/posts/${prefixRemoved}`
  const imageImporter = imagesGlob[absolutePath]

  if (!imageImporter) {
    return null
  }

  // Import image module and extract its metadata
  const imageMetadata = await imageImporter()
    .then(importedModule => importedModule.default)
    .catch((error) => {
      console.warn(`Failed to import image: ${absolutePath}`, error)
      return null
    })

  if (!imageMetadata) {
    return null
  }

  // Create optimized image from metadata
  const optimizedImage = await getImage({ src: imageMetadata })
  return new URL(optimizedImage.src, baseUrl).toString()
}

// Export memoized version
const getAbsoluteImageUrl = memoize(_getAbsoluteImageUrl)

/**
 * Fix relative image paths in HTML content
 *
 * @param htmlContent HTML content string
 * @param baseUrl Base URL of the site
 * @returns Processed HTML string with all image paths converted to absolute URLs
 */
async function fixRelativeImagePaths(htmlContent: string, baseUrl: string): Promise<string> {
  const htmlDoc = parse(htmlContent)
  const images = htmlDoc.getElementsByTagName('img')
  const imagePromises = []

  for (const img of images) {
    const src = img.getAttribute('src')
    if (!src) {
      continue
    }

    imagePromises.push((async () => {
      try {
        // Skip absolute URLs and unsupported sources
        if (!src.startsWith('./') && !src.startsWith('../') && !src.startsWith('_images/')) {
          return
        }

        // Process images from content/posts
        const absoluteImageUrl = await getAbsoluteImageUrl(src, baseUrl)
        if (absoluteImageUrl) {
          img.setAttribute('src', absoluteImageUrl)
        }
      }
      catch (error) {
        console.warn(`Failed to convert relative image path to absolute URL: ${src}`, error)
      }
    })())
  }

  await Promise.all(imagePromises)

  return htmlDoc.toString()
}

async function _generateFeed(lang?: Language) {
  const currentUI = ui[lang as keyof typeof ui] ?? ui[defaultLocale as keyof typeof ui] ?? {}
  const siteURL = lang ? `${url}${base}/${lang}` : `${url}${base}/`

  // Language-aware selection (includes inferred base-language posts)
  const recentPosts = (await getPosts(lang))
    .slice(0, 25)

  // Create Feed instance
  const feed = new Feed({
    title: i18nTitle ? currentUI.title : title,
    description: i18nTitle ? currentUI.description : description,
    id: siteURL,
    link: siteURL,
    language: lang ?? themeConfig.global.locale,
    copyright: `Copyright © ${new Date().getFullYear()} ${author}`,
    updated: getLatestFeedDate(recentPosts),
    generator: 'Astro-Theme-Retypeset with Feed for Node.js',

    feedLinks: {
      rss: new URL(lang ? `${base}/${lang}/rss.xml` : `${base}/rss.xml`, url).toString(),
      atom: new URL(lang ? `${base}/${lang}/atom.xml` : `${base}/atom.xml`, url).toString(),
    },

    author: {
      name: author,
      link: `${url}${base}/`,
    },
  })

  // Process post content in parallel, then add items in deterministic order
  const items = await Promise.all(
    recentPosts.map(async (post) => {
      const slug = getPostSlug(post)
      const link = new URL(
        getPostPath(slug, (lang ?? defaultLocale) as Language),
        url,
      ).toString()

      // Optimize content processing
      const postContent = post.body
        ? sanitizeFeedHtml(
            await fixRelativeImagePaths(
              renderFeedMarkdown(post.body),
              `${url}${base}/`,
            ),
          )
        : ''

      // publishDate -> Atom:<published>, RSS:<pubDate>
      const publishDate = new Date(post.data.published)
      // updateDate -> Atom:<updated>, RSS has no update tag
      const updateDate = post.data.updated ? new Date(post.data.updated) : publishDate

      return {
        title: sanitizeFeedPlainTitle(post.data.title),
        id: link,
        link,
        description: escapeFeedHtmlText(getPostDescription(post, 'feed')),
        content: postContent,
        author: [{
          name: author,
          link: `${url}${base}/`,
        }],
        published: publishDate,
        date: updateDate,
      }
    }),
  )

  for (const item of items) {
    feed.addItem(item)
  }

  // Add follow verification if available
  if (follow?.feedID && follow?.userID) {
    feed.addExtension({
      name: 'follow_challenge',
      objects: {
        feedId: follow.feedID,
        userId: follow.userID,
      },
    })
  }

  return feed
}

const getMemoizedFeed = memoize(_generateFeed)

/**
 * >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
 * Generate a feed object supporting both RSS and Atom formats
 *
 * @param options Feed generation options
 * @param options.lang Optional language code
 * @returns A Feed instance ready for RSS or Atom output
 */
export async function generateFeed({ lang }: { lang?: Language } = {}) {
  return getMemoizedFeed(lang || undefined)
}

// >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
// Generate RSS 2.0 format feed
export async function generateRSS(context: APIContext) {
  const feed = await generateFeed({
    lang: context.params?.lang as Language | undefined,
  })

  // Add XSLT stylesheet to RSS feed
  let rssXml = feed.rss2()
  rssXml = rssXml.replace(
    '<?xml version="1.0" encoding="utf-8"?>',
    `<?xml version="1.0" encoding="utf-8"?>\n<?xml-stylesheet href="${base}/feeds/rss-style.xsl" type="text/xsl"?>`,
  )

  return new Response(rssXml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
    },
  })
}

// Generate Atom 1.0 format feed
export async function generateAtom(context: APIContext) {
  const lang = context.params?.lang as Language | undefined
  const feed = await generateFeed({ lang })

  // Convert Atom entry titles from type="html" CDATA to RFC 4287 plain-text XML nodes,
  // inject canonical xml:lang on <feed>, and attach the XSLT stylesheet preview.
  let atomXml = injectAtomXmlLang(
    normalizeAtomEntryTitles(feed.atom1()),
    (lang ?? defaultLocale) as Language,
  )
  atomXml = atomXml.replace(
    '<?xml version="1.0" encoding="utf-8"?>',
    `<?xml version="1.0" encoding="utf-8"?>\n<?xml-stylesheet href="${base}/feeds/atom-style.xsl" type="text/xsl"?>`,
  )

  return new Response(atomXml, {
    headers: {
      'Content-Type': 'application/atom+xml; charset=utf-8',
    },
  })
}
